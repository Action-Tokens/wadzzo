"use client";

import { AnimatePresence, motion, useMotionTemplate, useMotionValue } from "framer-motion";
import { useQueryParams, useRouter } from "~/lib/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ArPermissionGate, type PermState } from "~/components/ar/ArPermissionGate";
import { ArSceneWebGL } from "~/components/ar/ArSceneWebGL";
import {
  HuntButton,
  HuntCount,
  HuntPanel,
  HuntPieceTaken,
  HuntPuzzle,
} from "~/components/ar/HuntPanel";
import { PinGame } from "~/components/ar/PinGame";
import { CollectCelebration } from "~/components/fx/CollectCelebration";
import { HuntCompleteSheet } from "~/components/hunts/HuntCompleteSheet";
import { AppShell } from "~/components/shell/AppShell";
import { useAuth } from "~/lib/ar/store";
import { AR_CAPTURE_RADIUS, distanceMeters } from "@wadzzo/ar-core/ar/geo";
import type { ArPin } from "@wadzzo/ar-core/ar/types";
import { useDigging } from "~/lib/ar/digging";
import { useFeedback } from "~/lib/ar/feedback";
import {
  activeHunt,
  huntsHere,
  nextSpot,
  piecesInAr,
  pinsInCamera,
  pinsInSight,
  useFollowHunt,
  useHuntsAround,
} from "~/lib/ar/hunts";
import { useCamera } from "~/lib/ar/useCamera";
import { useDeviceHeading } from "~/lib/ar/useDeviceHeading";
import { useGeolocation } from "~/lib/ar/useGeolocation";
import { useCollectPin, useDiscoveryPins, usePins } from "~/lib/ar/usePins";
import { units } from "@wadzzo/platform/units";
import { api } from "~/utils/api";

/**
 * ── /ar ────────────────────────────────────────────────────────────────────
 *
 * Two states: the permission gate, then the scene.
 *
 * All three permissions are requested from the gate's single tap — see the
 * note in ArPermissionGate for why splitting them breaks iOS. The scene then
 * runs whether or not every one was granted: a denied camera falls back to
 * the simulated horizon, and a missing compass falls back to drag-to-look.
 * Refusing to show anything because one sensor said no would strand the
 * viewer on a dead screen.
 *
 * Two query params, deliberately different:
 *   ?pin=<id>     single-pin mode — only this pin renders, range ignored.
 *                 How a card you already own gets revisited in AR from
 *                 anywhere, since there's nothing left to walk up to.
 *   ?target=<id>  a soft preference — every nearby capturable pin still
 *                 renders and range still applies. How the map's "Capture
 *                 in AR" hands off a specific not-yet-collected pin: it
 *                 only breaks a tie in that pin's favour once you've
 *                 actually turned toward it, rather than pretending you
 *                 already collected the thing you're walking over to get.
 */

/**
 * Was a temporary kill switch while the compass got re-derived. The hand-
 * rolled trig in `heading.ts` has been replaced by a port of three.js's
 * `DeviceOrientationControls` (the technique LocAR.js and most location-AR
 * projects build on — found working in the sibling `bandfan` project),
 * expressed as a quaternion rather than raw matrix columns. Verified to
 * reproduce every existing unit-tested case exactly before the switch below
 * went back to `true`. Left in place rather than removed, in case it's ever
 * needed again.
 */
const COMPASS_ENABLED = true;

/** How long a piece just taken flies and rests in its place before the hunt goes on. */
const PIECE_FLIES_MS = 1_900;

export default function ArScreen() {
  const router = useRouter();
  const { query: urlQuery, ready: urlReady } = useQueryParams();
  const focusPinId = typeof urlQuery.pin === "string" ? urlQuery.pin : undefined;
  const preferPinId = typeof urlQuery.target === "string" ? urlQuery.target : undefined;

  // Held or dragged on, the camera view must never select words (styles/globals.css).
  useEffect(() => {
    const page = document.documentElement;
    page.classList.add("ar-live");
    return () => page.classList.remove("ar-live");
  }, []);

  const [entered, setEntered] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [celebrating, setCelebrating] = useState<ArPin | null>(null);
  const [captureError, setCaptureError] = useState<string | null>(null);
  /** The pin whose collect game is on screen (docs/collect-games). */
  const [playing, setPlaying] = useState<ArPin | null>(null);
  /** Pins whose game is won but not collected yet: a failed collect is retried, never replayed. */
  const [won, setWon] = useState<ReadonlySet<string>>(() => new Set());

  const { fix, status: geoStatus } = useGeolocation();
  const camera = useCamera({ enabled: entered });
  const compass = useDeviceHeading();

  const requireAuth = useAuth((s) => s.requireAuth);
  const collectPin = useCollectPin();
  const feedback = useFeedback();

  const discoveryPins = useDiscoveryPins();

  /**
   * The map shows a locked, or already-collected, pin on purpose — a gated
   * drop you can see but can't take yet is the whole incentive to follow a
   * brand, and a collected one left visible (greyed) is a quiet "yes, you got
   * that." Both read fine in a 2D list you're browsing.
   *
   * `/ar` is a different job: someone opens the camera specifically to go
   * collect something. A coin in front of them that turns out to have
   * nothing behind it — locked, or already theirs — is a dead end, not
   * something to walk toward. So the scene only ever places pins they can
   * actually capture *right now*. Both flags are already resolved
   * server-side (`locked` against live follow state and token balance;
   * `collected` — including `multiPin: false`'s "claiming any one point
   * claims the whole group" rule — against their actual claims), so this
   * only reads them, never re-derives them.
   *
   * One exception: the pin `focusPinId` (`?pin=`) asks for. That mode exists
   * specifically to revisit a pin already in the collection — filtering it
   * out here would make its one job impossible.
   */
  const allPins = usePins();
  const around = useHuntsAround(fix);
  const hunts = useMemo(() => around.data ?? [], [around.data]);
  // Treasure hunts (docs/hunts): of each hunt only the next spot shows, as its puzzle piece,
  // whatever the viewer's filters; its other spots aren't there yet, or are found already.
  const { pieces, hidden } = useMemo(
    () => piecesInAr(hunts, focusPinId ?? null),
    [hunts, focusPinId],
  );
  const openPins = useMemo(
    () =>
      pinsInCamera({
        discovery: discoveryPins,
        all: allPins,
        focusPinId: focusPinId ?? null,
        pieces,
        hidden,
      }),
    [discoveryPins, allPins, focusPinId, pieces, hidden],
  );
  // Kept by id, so the list changes only when a pin comes into or leaves sight.
  const [shown, setShown] = useState<ReadonlySet<string>>(() => new Set());
  const inSight = new Set(pinsInSight(openPins, fix, focusPinId ?? null, shown).map((p) => p.id));
  if (inSight.size !== shown.size || [...inSight].some((id) => !shown.has(id))) setShown(inSight);
  const pins = useMemo(() => openPins.filter((p) => shown.has(p.id)), [openPins, shown]);

  const opened = useFollowHunt((s) => s.huntId);
  /** The piece just taken, while it flies into the puzzle. */
  const [taken, setTaken] = useState<{ huntId: string; index: number } | null>(null);
  const [finishedId, setFinishedId] = useState<string | null>(null);
  const utils = api.useUtils();
  const shownHunt = taken
    ? hunts.find((h) => h.id === taken.huntId)
    : focusPinId
      ? null
      : activeHunt(hunts, fix, opened);
  const playedHere = useMemo(() => huntsHere(hunts, fix), [hunts, fix]);
  const finished = hunts.find((h) => h.id === finishedId) ?? null;

  const [puzzleOpen, setPuzzleOpen] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const fresh = taken && taken.huntId === shownHunt?.id ? taken.index : null;
  const spot = shownHunt ? nextSpot(shownHunt, fix) : null;
  // The treasure map's height: the camera view keeps its middle in the part above it.
  const mapHeight = useMotionValue(0);
  const mapHeightPx = useMotionTemplate`${mapHeight}px`;

  // Holes are dug anew on the next visit.
  useEffect(() => () => useDigging.getState().clear(), []);

  // The next spot has come into range: felt, so the phone can hang down on the way there.
  const spotPin = spot && !spot.unavailable ? spot.pinId : null;
  const near = fix !== null && spot !== null && distanceMeters(fix, spot) <= AR_CAPTURE_RADIUS;
  const told = useRef<string | null>(null);
  useEffect(() => {
    if (!entered || !near || !spotPin || told.current === spotPin) return;
    told.current = spotPin;
    feedback.cameIntoRange();
  }, [entered, near, spotPin, feedback]);

  // Pins and hunts load apart: a piece saved in between is collected in one and still to be found in
  // the other, and nothing would stand at its spot. The hunts are asked for again.
  const behind = Boolean(spotPin && !taken && allPins.find((p) => p.id === spotPin)?.collected);
  useEffect(() => {
    if (behind) void utils.hunts.nearby.invalidate();
  }, [behind, utils]);

  useEffect(() => {
    if (!taken) return;
    const id = setTimeout(() => {
      setTaken(null);
      const { celebrated, markCelebrated } = useFollowHunt.getState();
      const h = hunts.find((x) => x.id === taken.huntId);
      if (h?.progress.complete && !celebrated.includes(h.id)) {
        markCelebrated(h.id);
        setFinishedId(h.id);
      }
    }, PIECE_FLIES_MS);
    return () => clearTimeout(id);
  }, [taken, hunts]);

  useEffect(() => {
    if (!captureError) return;
    const id = setTimeout(() => setCaptureError(null), 5_000);
    return () => clearTimeout(id);
  }, [captureError]);

  const states = useMemo<Record<"camera" | "location" | "motion", PermState>>(
    () => ({
      camera:
        camera.state === "ready"
          ? "granted"
          : camera.state === "denied"
            ? "denied"
            : camera.state === "unsupported"
              ? "unsupported"
              : "pending",
      // Was `fix ? "granted" : "pending"` — a real denial sat as "pending"
      // forever, since the watch never resolves once blocked, and the user
      // never saw why AR wasn't coming up.
      location: fix ? "granted" : geoStatus === "denied" ? "denied" : "pending",
      // `unsupported` rather than the hook's own (permanently "pending")
      // state while the switch above is off — its existing copy already
      // reads "Not available on this device — you'll be able to drag to
      // look around instead," which is exactly true right now, just for a
      // different reason than usual.
      motion: COMPASS_ENABLED ? compass.permission : "unsupported",
    }),
    [camera.state, fix, geoStatus, compass.permission],
  );

  /**
   * One gesture, all three asks. Sequenced rather than raced: iOS shows one
   * system sheet at a time and drops whichever prompt arrives while another
   * is open.
   *
   * The order within that sequence is not arbitrary. iOS only honours
   * `DeviceOrientationEvent.requestPermission()` for a few seconds after the
   * tap that triggered this handler — call it too late and it's silently
   * refused, no dialog, no error. `camera.start()` calls `getUserMedia`,
   * which puts up its own native "Allow Camera" sheet; the time a person
   * takes to tap that routinely runs past compass's window. So compass goes
   * first, untouched by any prior await, and camera follows once compass's
   * own prompt has already been shown (`requestPermission()` only needs the
   * gesture to *start* the request, not to still be live when it resolves).
   *
   * Every step is bounded. `getUserMedia` never settles while its permission
   * bubble sits unanswered, and a viewer who wanders off mid-prompt would
   * otherwise be stranded on a disabled "Asking…" button with no way back.
   * Past the deadline we enter anyway — the scene is fully usable on the
   * simulated horizon, and because the video takes a callback ref, a stream
   * that resolves later still wires itself up and fades in. Nothing is lost
   * by not waiting.
   */
  const handleRequest = useCallback(async () => {
    setRequesting(true);
    setError(null);

    // Fires DeviceOrientationEvent's prompt (where it exists) while the tap
    // that called this handler is still fresh. No `within()` wrapper here —
    // racing it against a timeout would still let the timeout's `setTimeout`
    // callback run on a later tick, but the call itself needs to happen now,
    // synchronously relative to everything before it. Skipped while the
    // compass is switched off above — no point prompting for a sensor the
    // scene won't read from.
    if (COMPASS_ENABLED) await compass.request();

    /** Resolve to `null` if `p` hasn't settled within `ms`. */
    const within = <T,>(p: Promise<T>, ms: number) =>
      Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms))]);

    const gotCamera = await within(camera.start(), 12_000);

    // The `prefer-optional-chain` rule suggests `navigator?.x` here, which does
    // NOT work: optional chaining guards null/undefined *values*, not undeclared
    // identifiers. `navigator` is genuinely absent as a global during Next.js
    // SSR, where `navigator?.x` still throws a ReferenceError. The `typeof`
    // check is the only safe form, so the rule is suppressed rather than obeyed.

    if (typeof navigator !== "undefined" && navigator.geolocation) {
      // The watch in useGeolocation already triggers the location prompt; this
      // just gives the gate something to wait on before it steps aside.
      await new Promise<void>((resolve) =>
        navigator.geolocation.getCurrentPosition(
          () => resolve(),
          () => resolve(),
          { enableHighAccuracy: true, timeout: 8_000 },
        ),
      );
    }

    setRequesting(false);

    if (gotCamera === false) {
      setError(
        "Camera unavailable — entering with a simulated view. Pin placement and capture still work.",
      );
    }
    setEntered(true);
  }, [camera, compass]);

  /**
   * The celebration only fires once the claim is actually recorded. Showing it
   * optimistically would mean congratulating someone on a card they didn't
   * get — the server can still refuse for range, eligibility or stock, and
   * those refusals are exactly the ones worth reading.
   */
  const collect = useCallback(
    (pin: ArPin) => {
      if (!requireAuth("ar")) return setPlaying(null);
      if (!fix) {
        setPlaying(null);
        setCaptureError("Waiting for a location fix before capturing.");
        return;
      }
      setCaptureError(null);
      collectPin.mutate(
        { locationId: pin.id, lat: fix.lat, lng: fix.lng, units: units() },
        {
          onSuccess: () => {
            feedback.captured(pin.rarity);
            // Collected: nothing left to try again.
            setWon((prev) => {
              const next = new Set(prev);
              next.delete(pin.id);
              return next;
            });
            const hunt = hunts.find((h) => h.spots.some((s) => s.pinId === pin.id));
            const spot = hunt?.spots.find((s) => s.pinId === pin.id);
            if (!hunt || !spot) return setCelebrating(pin);
            // A hunt goes on right here: its piece flies into the puzzle.
            useFollowHunt.getState().follow(hunt.id);
            setTaken({ huntId: hunt.id, index: spot.position - 1 });
            void utils.hunts.invalidate();
          },
          onError: (err) => setCaptureError(err.message),
          // A game stays up, showing the pin it won, until the server has answered.
          onSettled: () => setPlaying(null),
        },
      );
    },
    [requireAuth, fix, collectPin, feedback, hunts, utils],
  );

  /** Before digging, so nobody digs for a piece they can't take. */
  const mayDig = useCallback(() => {
    if (!requireAuth("ar")) return false;
    if (fix) return true;
    setCaptureError("Waiting for a location fix before digging.");
    return false;
  }, [requireAuth, fix]);

  /** The button: opens the pin's game first. A hunt's piece, or a pin already won, goes straight on. */
  const handleCapture = useCallback(
    (pin: ArPin) => {
      if (collectPin.isPending) return;
      if (!pin.game || won.has(pin.id)) return collect(pin);
      // Checked before the game, so nobody plays for a pin they can't take.
      if (!requireAuth("ar")) return;
      if (!fix) {
        setCaptureError("Waiting for a location fix before capturing.");
        return;
      }
      setCaptureError(null);
      setPlaying(pin);
    },
    [collectPin.isPending, collect, won, requireAuth, fix],
  );

  if (!entered) {
    return (
      <AppShell tabs={false} bleed>
        <ArPermissionGate
          states={states}
          requesting={requesting}
          onRequest={handleRequest}
          error={error}
        />
      </AppShell>
    );
  }

  // A game is played on the whole screen.
  const panel = shownHunt && !playing ? shownHunt : null;

  return (
    <AppShell tabs={false} bleed>
      <motion.div
        // Moved up by half of what the map covers, never resized: the lens and the scene stay
        // matched, and dragging the map costs nothing. The controls make up for it (arcade.css).
        style={{ "--hunt-map": mapHeightPx } as never}
        className="ar-over-map absolute inset-0"
      >
        <ArSceneWebGL
          pins={pins}
          pieces={pieces}
          fix={fix}
          onCapture={handleCapture}
          won={won}
          viro={urlQuery.engine !== "three"}
          busyPinId={collectPin.isPending ? collectPin.variables.locationId : null}
          paused={playing !== null}
          videoElement={camera.videoNode}
          focusPinId={focusPinId}
          ignoreRange={Boolean(focusPinId)}
          preferPinId={preferPinId}
          onDig={mayDig}
          hunting={
            panel && {
              pinId: spotPin,
              map: mapOpen,
              taking: fresh !== null,
              corner: <HuntCount hunt={panel} fresh={fresh} onOpen={() => setPuzzleOpen(true)} />,
            }
          }
          videoEl={
            <video
              // Callback ref, not a plain one: the stream is acquired on the
              // permission gate, before this element exists.
              ref={camera.attachVideo}
              playsInline
              muted
              autoPlay
              className="absolute inset-0 z-0 h-full w-full object-cover transition-opacity duration-300"
              // Transparent until frames actually arrive, so there's no flash of
              // an empty black box before the feed comes up.
              style={{ opacity: camera.isPlaying ? 1 : 0 }}
            />
          }
        />
      </motion.div>

      {panel && (
        <>
          {!mapOpen &&
            (fresh === null ? (
              <HuntButton
                hunt={panel}
                count={playedHere.length}
                fix={fix}
                onOpen={() => setMapOpen(true)}
              />
            ) : (
              <HuntPieceTaken hunt={panel} fresh={fresh} />
            ))}
          {mapOpen && (
            <HuntPanel
              hunt={panel}
              others={playedHere}
              fix={fix}
              fresh={fresh}
              height={mapHeight}
              onPuzzle={() => setPuzzleOpen(true)}
              onClose={() => setMapOpen(false)}
            />
          )}
          <HuntPuzzle
            hunt={panel}
            fix={fix}
            open={puzzleOpen}
            onClose={() => setPuzzleOpen(false)}
          />
        </>
      )}
      {finished && <HuntCompleteSheet hunt={finished} open onClose={() => setFinishedId(null)} />}

      {playing && (
        <PinGame
          key={playing.id}
          pin={playing}
          onWin={() => {
            setWon((prev) => new Set(prev).add(playing.id));
            collect(playing);
          }}
          onClose={() => setPlaying(null)}
          onFailed={() => {
            setPlaying(null);
            setCaptureError("Couldn't open the game. Check your connection and try again.");
          }}
        />
      )}

      {/* Why a capture was refused — range, eligibility, or stock. Sits above
          the scene because the reticle is where the viewer is looking when it
          happens. */}
      <AnimatePresence>
        {captureError && (
          <motion.div
            style={{ x: "-50%", top: "calc(var(--ar-top-inset) + 64px)" }}
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            className="ar-glass absolute left-1/2 z-50 max-w-[min(86%,23rem)] rounded-2xl px-4 py-2.5"
          >
            <p className="font-hud text-ar-danger text-center text-[11px] leading-relaxed font-semibold tracking-[0.03em]">
              {captureError}
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {celebrating && (
          <CollectCelebration
            pin={celebrating}
            onDone={() => {
              const id = celebrating.id;
              setCelebrating(null);
              // Another pin taken on a hunt's way: the hunt goes on, with any hole begun.
              if (shownHunt) return;
              void router.push(`/collection/${id}`);
            }}
          />
        )}
      </AnimatePresence>
    </AppShell>
  );
}
