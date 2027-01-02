import { ViroARSceneNavigator, type ViroCameraTransform } from "@reactvision/react-viro";
import { router, useIsFocused, useLocalSearchParams } from "expo-router";
import { ChevronLeft, ChevronRight, Crosshair, Puzzle } from "lucide-react-native";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, { FadeInDown, FadeInUp, FadeOutDown, FadeOutUp } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ArPermissionGate, type PermState } from "~/components/ar/ArPermissionGate";
import { ArWorld, PIN_SIZE, type ArWorldProps, type PlacedPin } from "~/components/ar/ArWorld";
import { Reticle } from "~/components/ar/ArHud";
import { LiveCompass, LiveEdgeArrows, LiveRadar, poseMoved, useArPose, type Pose } from "~/components/ar/LiveHud";
import { CameraModeSwitch } from "~/components/ar/CameraModeSwitch";
import { CollectButton } from "~/components/ar/CollectButton";
import { DigControl, DigGuide, DigPad } from "~/components/ar/DigControls";
import { PinGame } from "~/components/ar/PinGame";
import { CollectCelebration } from "~/components/fx/CollectCelebration";
import { HuntCompleteSheet } from "~/components/hunts/HuntCompleteSheet";
import { HuntButton, HuntMapPanel, PANEL_SHARE } from "~/components/hunts/HuntMapPanel";
import { HuntOverlay } from "~/components/hunts/HuntOverlay";
import { Glass } from "~/components/ui/surfaces";
import { Text } from "~/components/ui/Text";
import { useCollectPin, usePinQuery, usePinsQuery } from "~/lib/api/queries";
import { DIG_STROKES } from "~/lib/ar/dig";
import { followSite, resetDigging, useSite, useStrokes } from "~/lib/ar/digging";
import { useFeedback } from "~/lib/ar/feedback";
import { AR_CAPTURE_RADIUS, distanceMeters, formatDistance } from "~/lib/ar/geo";
import { arTextureUrl, coinImage, coverTextureUrl, useArTextures } from "~/lib/ar/arTexture";
import { useCameraHeading } from "~/lib/ar/cameraHeading";
import { useGeolocation } from "~/lib/ar/location";
import { pinArea, useDiscoveryPins } from "~/lib/ar/pins";
import { isCapturable } from "~/lib/ar/rarity";
import { checkPermissions, requestPermissions, type PermKey, type PermStates } from "~/lib/camera/permissions";
import type { ArPin } from "~/lib/ar/types";
import { useSession } from "~/lib/auth/session";
import { useFollowHunt, useHuntsAround } from "~/lib/hunts/api";
import { activeHunt, huntsHere, piecesInAr, pinsInCamera } from "~/lib/hunts/rules";
import type { FanHunt } from "~/lib/hunts/types";
import { calibrate, placeAgain, placeInScene, VIEW_ONLY_RADIUS_M, viewOnlyTarget, type Calibration } from "~/lib/viro/placement";
import { PIN_RADIUS_M } from "~/lib/viro/coinGeometry";
import { initialAim, pickAimed, stepAim, tapAim, type AimTarget } from "~/lib/ar/aim";
import { hidingIt, nextBehind, pinsUnder, stackCount, type Under } from "~/lib/ar/stack";
import { useColors } from "~/theme/theme";
import { useDistanceUnits } from "~/lib/units";

const MAX_PINS = 25;
/** How wide a pin's card is for each metre away: most of the screen, near or far. */
const CARD_WIDTH = 0.32;
const NONE: readonly string[] = [];
/**
 * Pins within this distance are placed in AR; they become capturable inside
 * AR_CAPTURE_RADIUS (75 m — also what the server enforces). The ones between
 * 75 and 200 m show as "walk closer".
 */
const AR_VISIBLE_RADIUS_M = 200;
/** How long a piece just taken flies and rests in its place before the hunt goes on (the web's). */
const PIECE_FLIES_MS = 1_900;
const EMPTY_HUNTS: FanHunt[] = [];
/** A piece out of the ground is seen this long before it is collected. */
const PIECE_RISES_MS = 1_100;


/**
 * ── /ar ────────────────────────────────────────────────────────────────────
 *
 * Port of wadzzoAR's AR screen onto ViroReact. Same rules:
 *  - only pins you can capture *right now* are placed (not locked, not
 *    already yours) — except `?pin=`, the single-pin "view in AR" mode, which
 *    exists to revisit owned cards and ignores range (drawn ≤30 m away on its
 *    true bearing);
 *  - `?target=` prefers one pin once it's in the focus cone;
 *  - aiming is the pointer: a pin under the reticle for 550 ms opens its card,
 *    400 ms off it closes it;
 *  - the capture is only celebrated after the server records it;
 *  - treasure hunts (docs/hunts): a hunt's next spot is a marked area, never a coin, and its
 *    other spots aren't there yet. In range its piece is dug up out of the real ground (lib/ar/digging)
 *    and flies into the puzzle.
 */
export default function ArScreen() {
  const { c, rarity: rc } = useColors();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ pin?: string; target?: string }>();
  const focusPinId = params.pin;
  const preferPinId = params.target;

  const focused = useIsFocused();
  const [perm, setPerm] = useState<Record<"camera" | "location" | "motion", PermState>>({ camera: "pending", location: "pending", motion: "pending" });
  const [entered, setEntered] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [gateError, setGateError] = useState<string | null>(null);

  // Skip the gate once the camera is allowed and location has been answered.
  // The camera launcher explains these before routing here, so a user who
  // already said no to location isn't stopped a second time — the AR HUD
  // shows "Finding your location…" instead. Deep links (/ar?target=…) that
  // skip the launcher still meet the gate if nothing's been asked yet.
  useEffect(() => {
    void (async () => {
      const { states } = await checkPermissions(AR_PERMS);
      const next = asGateStates(states);
      setPerm(next);
      if (next.camera === "granted" && next.location !== "pending") setEntered(true);
    })();
  }, []);

  const request = useCallback(async () => {
    setRequesting(true);
    setGateError(null);
    const next = asGateStates((await requestPermissions(AR_PERMS)).states);
    setPerm(next);
    setRequesting(false);
    if (next.camera !== "granted") {
      setGateError("AR needs the camera. Allow it in Settings to continue.");
      return;
    }
    if (next.location !== "granted") setGateError("Without location, pins can't be placed — you'll see an empty scene.");
    setEntered(true);
  }, []);

  if (!entered) return <ArPermissionGate states={perm} requesting={requesting} onRequest={() => void request()} error={gateError} />;

  // The AR session (ARKit + camera + per-frame pose callbacks into JS) only
  // lives while this screen is in front. A device CPU report caught ARKit
  // still running while the app sat on the map — 60% CPU and memory climbing
  // ~3 MB/s until the whole app froze. Unmounting the navigator tears it down.
  if (!focused) return <View style={{ flex: 1, backgroundColor: "#000" }} />;

  return <ArSession focusPinId={focusPinId} preferPinId={preferPinId} insetsTop={insets.top} insetsBottom={insets.bottom} c={c} rc={rc} />;
}

const AR_PERMS: PermKey[] = ["camera", "location", "motion"];

function asGateStates(s: PermStates): Record<"camera" | "location" | "motion", PermState> {
  return { camera: s.camera ?? "pending", location: s.location ?? "pending", motion: s.motion ?? "pending" };
}

/** In range and still in the ground: it is dug up, not aimed at. */
const diggable = (p: PlacedPin) => Boolean(p.buried) && p.distance <= AR_CAPTURE_RADIUS;

function ArSession({
  focusPinId,
  preferPinId,
  insetsTop,
  insetsBottom,
  c,
  rc,
}: {
  focusPinId?: string;
  preferPinId?: string;
  insetsTop: number;
  insetsBottom: number;
  c: ReturnType<typeof useColors>["c"];
  rc: ReturnType<typeof useColors>["rarity"];
}) {
  // Redraw when the person switches feet/miles and meters/km.
  useDistanceUnits();
  const { fix } = useGeolocation();
  // Only once location is allowed (a fix implies it) — iOS rejects the heading watch before that.
  // The back camera's direction, not the top edge's (they differ on Android; see cameraHeading.ts).
  const { heading } = useCameraHeading(fix != null);
  // AR only ever places pins within 200 m: the nearby circle is plenty (and
  // it's the same area the map loads first, so it's usually already cached).
  const { pins: discovery } = useDiscoveryPins(pinArea(fix));
  // Every pin around, whatever the fan's filters: a hunt's next spot shows regardless of them.
  const { pins: allPins } = usePinsQuery(pinArea(fix));
  const { data: focusPin } = usePinQuery(focusPinId ?? null);
  const around = useHuntsAround(fix);
  const hunts = around.data ?? EMPTY_HUNTS;
  // Of each hunt only the next spot shows, as its puzzle piece; its other spots aren't there yet,
  // or are found already. A hunt spot is never a coin (not even before the hunts have loaded).
  const { pieces, hidden } = useMemo(() => piecesInAr(hunts, focusPinId ?? null), [hunts, focusPinId]);
  const collect = useCollectPin();
  const feedback = useFeedback();
  const requireAuth = useSession((s) => s.requireAuth);

  const [tracking, setTracking] = useState(false);
  const [cal, setCal] = useState<Calibration | null>(null);
  const poseRef = useRef<Pose | null>(null);
  const lastPoseUpdate = useRef(0);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [celebrating, setCelebrating] = useState<ArPin | null>(null);
  const [captureError, setCaptureError] = useState<string | null>(null);
  /** Hunt only: the camera shows treasure-hunt pieces and hides every other pin. Off by default. */
  const [huntOnly, setHuntOnly] = useState(false);
  /** The pin being collected: its button stays on screen until the server answers, wherever you aim. */
  const [capturing, setCapturing] = useState<ArPin | null>(null);
  /** The pin whose collect game is on screen (docs/collect-games). */
  const [playing, setPlaying] = useState<ArPin | null>(null);
  /** Pins whose game is won but not collected yet: a failed collect is retried, never replayed. */
  const [won, setWon] = useState<ReadonlySet<string>>(() => new Set());
  /** The game covers the camera: what's aimed at stays as it was, and the HUD rests. */
  const playingRef = useRef(false);
  useEffect(() => {
    playingRef.current = playing !== null;
  }, [playing]);

  // Same rule as the web: only what you can take now, or the one ?pin=.
  // Everything that can be in the scene right now (look-ups for placed pins).
  const pool = useMemo(() => {
    if (focusPinId) return focusPin ? pinsInCamera({ discovery: [focusPin], all: [focusPin], focusPinId, pieces, hidden }) : [];
    return pinsInCamera({ discovery, all: allPins, focusPinId: null, pieces, hidden });
  }, [discovery, allPins, focusPinId, focusPin, pieces, hidden]);

  // Which pins to place when calibrating: those within AR_VISIBLE_RADIUS_M,
  // nearest first, at most MAX_PINS (a performance cap). `?pin=` view mode
  // shows its one pin regardless of distance.
  const pins = useMemo(() => {
    if (focusPinId) return pool;
    if (!fix) return [];
    return pool
      .map((p) => ({ p, d: distanceMeters(fix, p) }))
      .filter(({ d }) => d <= AR_VISIBLE_RADIUS_M)
      .sort((a, b) => a.d - b.d)
      .slice(0, MAX_PINS)
      .map(({ p }) => p);
  }, [pool, focusPinId, fix]);

  // Aiming runs here, on every camera frame (lib/ar/aim): what's in the scene and the preferred
  // pin are kept in refs so this callback stays the same.
  const aimTargets = useRef<AimTarget[]>([]);
  const preferRef = useRef(preferPinId);
  /** The hunt spot in range to dig at (lib/ar/digging). */
  const digTarget = useRef<{ id: string; position: readonly number[] } | null>(null);
  const aim = useRef(initialAim());
  useEffect(() => {
    preferRef.current = preferPinId;
  }, [preferPinId]);
  const showFocus = useCallback((id: string | null) => {
    setFocusedId((prev) => (prev === id ? prev : id));
  }, []);
  // Pins behind each other (lib/ar/stack): the ones under the crosshair, the one stepped to, and
  // the ones set aside so it shows.
  const under = useRef<Under[]>([]);
  const chosen = useRef<string | null>(null);
  /** The ones stepped through, with the one started at. */
  const seen = useRef(new Set<string>());
  const [aside, setAside] = useState(NONE);
  const [stack, setStack] = useState({ at: 0, of: 0 });
  const onPinTap = useCallback(
    (tapped: string) => {
      // Tapped again: on to the one behind it.
      const id = (tapped === aim.current.focused && nextBehind(under.current, seen.current)) || tapped;
      chosen.current = id;
      setAside(hidingIt(under.current, id));
      aim.current = tapAim(aim.current, id, Date.now());
      showFocus(id);
    },
    [showFocus],
  );

  const onCamera = useCallback((t: ViroCameraTransform) => {
    const p = { position: t.position as number[], forward: t.forward as number[] };
    poseRef.current = p;
    if (playingRef.current) {
      // The game stands still in the world: it needs every move of the phone.
      useArPose.setState({ pose: { ...p, up: t.up as number[] } });
      return;
    }
    const now = Date.now();
    followSite(p, digTarget.current, now);
    const before = aim.current.focused;
    const here = pinsUnder(p, aimTargets.current);
    under.current = here;
    const kept = here.some((u) => u.id === chosen.current) ? chosen.current : null;
    aim.current = stepAim(aim.current, kept ?? pickAimed(p, aimTargets.current, aim.current, preferRef.current), now);
    const open = aim.current.focused;
    if (open !== before) showFocus(open);
    if (chosen.current && chosen.current !== open) {
      // Looked away, or at another pin: everything is back in the picture.
      chosen.current = null;
      setAside(NONE);
    } else if (kept) {
      const hiding = hidingIt(here, kept);
      setAside((was) => (hiding.every((id) => was.includes(id)) ? was : [...new Set([...was, ...hiding])]));
    }
    if (!open || !seen.current.has(open)) seen.current = new Set(open ? [open] : []);
    const { at, of } = stackCount(here, open, seen.current);
    setStack((was) => (was.at === at && was.of === of ? was : { at, of }));
    // The radar, arrows and compass redraw only when the phone really moved.
    if (now - lastPoseUpdate.current > 100 && poseMoved(useArPose.getState().pose, p)) {
      lastPoseUpdate.current = now;
      useArPose.setState({ pose: p });
    }
  }, [showFocus]);
  // A new AR view starts without the last one's camera position, and with no hole dug.
  useEffect(
    () => () => {
      useArPose.setState({ pose: null });
      resetDigging();
    },
    [],
  );

  // ── Setup ──
  // Place pins as soon as tracking is normal and we have a fix + compass (no
  // extra settle wait — that only made AR slower to show anything).
  //
  // The set of pins is frozen at that moment: re-sorting the nearest 25 on
  // every GPS update (and on background refetches) swapped pins in and out
  // as you walked. A pin now only leaves the scene once it's no longer
  // capturable (e.g. you took it); Recalibrate picks up a fresh set.
  const [scenePinIds, setScenePinIds] = useState<string[] | null>(null);
  const doCalibrate = useCallback(() => {
    const p = poseRef.current;
    if (!p || !fix || heading == null) return false;
    setCal(calibrate(fix, p.position, p.forward, heading));
    setScenePinIds(pins.map((pin) => pin.id));
    return true;
  }, [fix, heading, pins]);
  useEffect(() => {
    if (!cal && tracking) doCalibrate();
  }, [cal, tracking, doCalibrate]);
  // A better GPS reading than the one the pins were placed from: place them again (lib/viro/placement).
  useEffect(() => {
    const p = poseRef.current;
    if (!fix || !p || !tracking || playingRef.current) return;
    setCal((was) => (was && placeAgain(was, fix, p.position)) || was);
  }, [fix, tracking]);
  // Calibrated before the pins had loaded (or before the `?pin=` one had):
  // take them once they arrive, instead of "Nothing within 200 m" until a
  // manual recalibrate. (Set while rendering, React's pattern for state
  // derived from props; it runs once, since the set is then non-empty.)
  if (cal && scenePinIds?.length === 0 && pins.length > 0) setScenePinIds(pins.map((pin) => pin.id));
  // A hunt goes on after a capture (docs/hunts): its next piece joins the scene as soon as it opens.
  const newPieces = cal && scenePinIds?.length && !focusPinId ? pins.filter((p) => pieces.has(p.id) && !scenePinIds.includes(p.id)) : [];
  if (scenePinIds && newPieces.length > 0) setScenePinIds([...scenePinIds, ...newPieces.map((p) => p.id)]);

  // Every coin face and card art is checked to download as a real image
  // before Viro gets it (a failed texture download crashes the app — see
  // arTexture.ts). A pin is placed once its checks are back.
  const textureUrls = useMemo(() => {
    const byId = new Map(pool.map((pin) => [pin.id, pin]));
    return (scenePinIds ?? []).flatMap((id) => {
      const pin = byId.get(id);
      if (!pin) return [];
      const cover = pieces.get(id)?.coverImage;
      const face = coinImage(pin);
      return [...(face ? [arTextureUrl(face)] : []), arTextureUrl(pin.imageUrl), ...(cover ? [coverTextureUrl(cover)] : [])];
    });
  }, [pool, scenePinIds, pieces]);
  const textures = useArTextures(textureUrls);

  // Each pin stands at its real place, one size: near looks large and far small by itself.
  const placed: PlacedPin[] = useMemo(() => {
    if (!cal || !fix || !scenePinIds) return [];
    const byId = new Map(pool.map((pin) => [pin.id, pin]));
    return scenePinIds.flatMap((id) => {
      const pin = byId.get(id);
      if (!pin) return [];
      const face = coinImage(pin);
      const faceOk = face ? textures.get(arTextureUrl(face)) : false;
      const artOk = textures.get(arTextureUrl(pin.imageUrl));
      const piece = pieces.get(pin.id) ?? null;
      const cover = piece?.coverImage ? coverTextureUrl(piece.coverImage) : null;
      const coverOk = cover ? textures.get(cover) : false;
      if (faceOk == null || artOk == null || coverOk == null) return []; // still checking
      const real = distanceMeters(fix, pin);
      const target = focusPinId ? viewOnlyTarget(cal.fix, pin) : pin;
      const position = placeInScene(cal, target);
      const capturable = isCapturable(pin);
      return {
        pin,
        position,
        // In steps of 5 m, so it doesn't change at every GPS reading.
        cardWidth: Math.max(1, Math.round((focusPinId ? Math.min(real, VIEW_ONLY_RADIUS_M) : real) / 5)) * 5 * CARD_WIDTH,
        aside: aside.includes(id),
        distance: real,
        capturable,
        reason: capturable ? null : pin.lockReason,
        faceOk,
        artOk,
        piece,
        // Its part of the hunt's cover, else the brand's picture, else (null) the platform's logo.
        picture: cover && coverOk ? { url: cover, part: true } : face && faceOk ? { url: arTextureUrl(face), part: false } : null,
        buried: pieces.has(pin.id) && capturable,
        // Hunt only: kept in the scene but not drawn. Taking pins out and putting them back made
        // Viro replay their pop-in, move them and could hang the camera view.
        // So is every pin while a game is on screen: the pin is in the game then.
        hidden: playing !== null || (huntOnly && !pieces.has(pin.id)),
      };
    });
  }, [cal, fix, pool, focusPinId, scenePinIds, textures, pieces, huntOnly, playing, aside]);

  // What can be aimed at (hidden pins can't, nor what is dug up): each pin's centre and how wide it is on screen.
  useEffect(() => {
    aimTargets.current = placed.filter((p) => !p.hidden && !diggable(p)).map((p) => ({ id: p.pin.id, position: p.position, radius: PIN_RADIUS_M * PIN_SIZE * 1.1 }));
  }, [placed]);

  const target = placed.find((p) => p.pin.id === focusedId && !p.hidden) ?? null;
  const inRange = target ? target.distance <= AR_CAPTURE_RADIUS || Boolean(focusPinId && target.pin.collected) : false;
  const armed = Boolean(target?.capturable && target.distance <= AR_CAPTURE_RADIUS);

  // Feedback whenever a pin takes the focus: the stronger "in range" cue if
  // it can be captured right now, otherwise the soft "aimed at it" tick.
  // Also when the focused pin *becomes* capturable (you walked into range).
  const lastFocused = useRef<string | null>(null);
  const lastArmed = useRef(false);
  useEffect(() => {
    const newFocus = focusedId !== null && focusedId !== lastFocused.current;
    if (newFocus) {
      if (armed) feedback.cameIntoRange();
      else feedback.focused();
    } else if (focusedId && armed && !lastArmed.current) {
      feedback.cameIntoRange();
    }
    lastFocused.current = focusedId;
    lastArmed.current = armed;
  }, [focusedId, armed, feedback]);

  // ── The hunt on screen (docs/hunts) ──
  const opened = useFollowHunt((s) => s.huntId);
  /** The piece just taken, while it flies into the puzzle. */
  const [taken, setTaken] = useState<{ huntId: string; index: number } | null>(null);
  const [finishedId, setFinishedId] = useState<string | null>(null);
  const shownHunt = taken ? (hunts.find((h) => h.id === taken.huntId) ?? null) : focusPinId ? null : activeHunt(hunts, fix, opened);
  const finished = hunts.find((h) => h.id === finishedId) ?? null;
  /** The hunt's map, opened by its button. It makes room for a piece just taken. */
  const { height: screenHeight } = useWindowDimensions();
  const [mapOpen, setMapOpen] = useState(false);
  const closeMap = useCallback(() => setMapOpen(false), []);
  const here = useMemo(() => huntsHere(hunts, fix), [hunts, fix]);
  const liveHunts = hunts.filter((h) => !h.ended && !h.progress.complete).length;
  const showMap = mapOpen && shownHunt !== null && !taken;
  const mapButton = !focusPinId && !showMap && !taken && (shownHunt !== null || liveHunts > 0);
  const openMap = () => (shownHunt ? setMapOpen(true) : router.push("/hunts"));

  // ── Digging (docs/hunts) ── One spot at a time: the hunt on screen first, then a hole already
  // begun, then the one it was, so two spots equally near don't take turns.
  const strokes = useStrokes((s) => s.strokes);
  const siteId = useSite((s) => s.pinId);
  const stage = useSite((s) => s.stage);
  const digPin = useMemo(() => {
    if (taken) return null;
    const rank = (p: PlacedPin) =>
      (shownHunt?.spots.some((s) => s.pinId === p.pin.id) ? 0 : 4) + (strokes[p.pin.id] ? 0 : 2) + (p.pin.id === siteId ? 0 : 1);
    return placed.filter((p) => !p.hidden && diggable(p)).sort((a, b) => rank(a) - rank(b) || a.distance - b.distance)[0] ?? null;
  }, [placed, taken, shownHunt, strokes, siteId]);
  useEffect(() => {
    digTarget.current = digPin ? { id: digPin.pin.id, position: digPin.position } : null;
  }, [digPin]);
  const digging = digPin !== null && digPin.pin.id === siteId && stage === "dig" ? digPin.pin : null;
  const dug = digging ? (strokes[digging.id] ?? 0) : 0;
  const [failedId, setFailedId] = useState<string | null>(null);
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
    const id = setTimeout(() => setCaptureError(null), 5000);
    return () => clearTimeout(id);
  }, [captureError]);

  const capture = useCallback(
    (pin: ArPin) => {
      const run = () => {
        if (!fix) {
          setPlaying(null);
          setCaptureError("Waiting for a location fix before capturing.");
          return;
        }
        setCaptureError(null);
        setFailedId(null);
        setCapturing(pin);
        collect.mutate(
          { id: pin.id, lat: fix.lat, lng: fix.lng },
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
              if (!hunt || !spot) {
                setCelebrating(pin);
                return;
              }
              // A hunt goes on right here: its piece flies into the puzzle (the collect refreshes hunts).
              useFollowHunt.getState().follow(hunt.id);
              setTaken({ huntId: hunt.id, index: spot.position - 1 });
            },
            onError: (err) => {
              setCaptureError(err.message);
              setFailedId(pin.id);
            },
            onSettled: () => {
              setCapturing(null);
              // The game stays up, showing the pin it won, until the server has answered.
              setPlaying(null);
            },
          },
        );
      };
      if (!requireAuth("ar", run)) {
        setPlaying(null); // signed out while playing: the sign-in sheet needs the screen
        return;
      }
      run();
    },
    [fix, collect, feedback, requireAuth, hunts],
  );

  /** The button: opens the pin's game first. A hunt's piece, or a pin already won, goes straight on. */
  const start = useCallback(
    (pin: ArPin) => {
      if (!pin.game || won.has(pin.id)) return capture(pin);
      // Signed in and located before the game, so nobody plays for a pin they can't take.
      const open = () => {
        if (!fix) {
          setCaptureError("Waiting for a location fix before capturing.");
          return;
        }
        setCaptureError(null);
        setPlaying(pin);
      };
      if (!requireAuth("ar", open)) return;
      open();
    },
    [won, capture, fix, requireAuth],
  );
  /** A stroke of the shovel. The last one brings the piece up, and it is collected. */
  const stroke = () => {
    if (!digging || capturing || dug >= DIG_STROKES) return false;
    if (dug === 0 && !requireAuth("ar", () => undefined)) return false;
    useStrokes.getState().stroke(digging.id);
    feedback.dug();
    return true;
  };
  // Out of the ground: seen for a moment, then collected. After a failure the fan tries again.
  const out = digging && dug >= DIG_STROKES && failedId !== digging.id && !capturing ? digging : null;
  const captureRef = useRef(capture);
  useEffect(() => {
    captureRef.current = capture;
  }, [capture]);
  useEffect(() => {
    if (!out) return;
    const id = setTimeout(() => captureRef.current(out), PIECE_RISES_MS);
    return () => clearTimeout(id);
  }, [out]);
  const onWin = useCallback(() => {
    if (!playing) return;
    setWon((prev) => new Set(prev).add(playing.id));
    capture(playing);
  }, [playing, capture]);
  const closeGame = useCallback(() => setPlaying(null), []);

  // Kept the same object until the scene really changes: a new one every pose tick (10 a second)
  // made the whole 3D scene re-render and re-send every coin to the native side.
  const viroProps: ArWorldProps = useMemo(
    () => ({ placed, focusedId, onCamera, onTracking: setTracking, onPinTap }),
    [placed, focusedId, onCamera, onPinTap],
  );

  return (
    <View style={{ flex: 1, backgroundColor: "#000" }}>
      <ViroARSceneNavigator style={StyleSheet.absoluteFill} autofocus worldAlignment="Gravity" initialScene={{ scene: ArWorld as never }} viroAppProps={viroProps} />

      {/* The camera's own controls step aside while a game is played over it. */}
      {!playing && (<>
      {digging && dug < DIG_STROKES && <DigPad onStroke={stroke} />}
      <Reticle locked={Boolean(target)} armed={armed} />
      {cal && <LiveEdgeArrows placed={stage === "find" ? placed : placed.filter((p) => p !== digPin)} focusedId={focusedId} rc={rc} />}
      <LiveCompass cal={cal} heading={heading} top={insetsTop + 64} />

      <View pointerEvents="box-none" style={{ position: "absolute", top: insetsTop + 14, left: 16, right: 16, flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", zIndex: 30 }}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace("/map"))} accessibilityLabel="Leave AR">
          <Glass style={{ height: 36, borderRadius: 18, flexDirection: "row", alignItems: "center", gap: 4, paddingLeft: 6, paddingRight: 12 }}>
            <ChevronLeft size={17} strokeWidth={2.4} color={c("ar-text-dim")} />
            <Text className="font-hud text-[10px] font-semibold uppercase tracking-[1.4px] text-ar-dim">Exit</Text>
          </Glass>
        </Pressable>
        <View style={{ position: "absolute", left: 0, right: 0, alignItems: "center" }} pointerEvents="box-none">
          <CameraModeSwitch mode="ar" />
        </View>
        <LiveRadar placed={placed} focusedId={focusedId} rc={rc} />
      </View>

      {captureError && (
        <Animated.View entering={FadeInUp} exiting={FadeOutUp} style={{ position: "absolute", top: insetsTop + 140, left: 0, right: 0, alignItems: "center", zIndex: 50 }}>
          <Glass style={{ borderRadius: 16, paddingHorizontal: 16, paddingVertical: 10, maxWidth: "86%" }}>
            <Text className="font-hud text-center text-[11px] font-semibold leading-5 text-ar-danger">{captureError}</Text>
          </Glass>
        </Animated.View>
      )}

      {/* Bottom action — just the action; the card beside the coin says the rest. */}
      <View pointerEvents="box-none" style={{ position: "absolute", left: 16, right: 16, bottom: showMap ? screenHeight * PANEL_SHARE.half + 8 : Math.max(6, insetsBottom - 6), zIndex: 30 }}>
        {/* Pins behind each other. Outside the pin's own animation, so it stays put while stepping. */}
        {target && !capturing && stack.of > 1 && (
          <Pressable onPress={() => onPinTap(target.pin.id)} accessibilityRole="button" accessibilityLabel={`Pin ${stack.at} of ${stack.of} here. Next`} hitSlop={8} style={{ alignSelf: "center", marginBottom: 10 }}>
            <Glass style={{ height: 36, borderRadius: 18, flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 16, paddingRight: 10 }}>
              <Text className="font-hud text-[11px] font-semibold uppercase tracking-[0.9px] text-ar-dim">{stack.at} of {stack.of} here</Text>
              <Text className="font-hud text-[11px] font-semibold uppercase tracking-[0.9px] text-ar-text">Next</Text>
              <ChevronRight size={15} strokeWidth={2.6} color={c("ar-text")} />
            </Glass>
          </Pressable>
        )}
        {capturing && capturing.id !== digging?.id ? (
          <Animated.View key={`capturing-${capturing.id}`} style={{ alignSelf: "center" }}>
            <CollectButton pin={capturing} busy />
          </Animated.View>
        ) : target && (
          <Animated.View key={target.pin.id} entering={FadeInDown.springify().stiffness(420).damping(32)} exiting={FadeOutDown} style={{ alignSelf: "center", width: "100%", maxWidth: mapButton ? 208 : 304 }}>
            {armed ? (
              <CollectButton pin={target.pin} retry={won.has(target.pin.id)} onCollect={start} />
            ) : (
              <Glass style={{ borderRadius: 22, paddingVertical: 12, paddingHorizontal: 16, alignItems: "center" }}>
                <Text className="font-hud text-[12px] font-bold uppercase tracking-[1.3px] text-ar-text" numberOfLines={1}>
                  {target.pin.title}
                </Text>
                <Text className="mt-1 text-[11.5px] text-ar-faint">
                  {target.capturable
                    ? inRange
                      ? "Hold steady…"
                      : `${formatDistance(target.distance)} away — walk closer to capture`
                    : (target.reason ?? (target.pin.collected ? "Already in your collection" : "Not available"))}
                </Text>
              </Glass>
            )}
          </Animated.View>
        )}
        {/* The hunt's spot here: how to get to the shovel, then the shovel. */}
        {digPin && siteId === digPin.pin.id && (
          <View pointerEvents="box-none" style={{ marginTop: 8 }}>
            {digging ? (
              <DigControl
                title={digging.title}
                strokes={dug}
                busy={capturing !== null || out !== null}
                failed={failedId === digging.id}
                onTap={() => void (failedId === digging.id ? capture(digging) : stroke())}
              />
            ) : (
              <DigGuide />
            )}
          </View>
        )}
        {/* Status, small, at the very bottom: finding bearings / nothing nearby / recalibrate (that
            last one only while nothing is aimed at, so it never sits under the collect button). */}
        <View pointerEvents="box-none" style={{ alignItems: "center", marginTop: 6 }}>
          {!cal ? (
            <Glass style={{ borderRadius: 999, paddingHorizontal: 12, paddingVertical: 5 }}>
              <Text className="font-hud text-[9px] font-semibold uppercase tracking-[1.2px] text-ar-dim">
                {!fix ? "Finding your location…" : heading == null ? "Waiting for the compass…" : "Hold still — finding your bearings"}
              </Text>
            </Glass>
          ) : placed.length === 0 && !shownHunt ? (
            <Glass style={{ borderRadius: 14, paddingHorizontal: 12, paddingVertical: 7, maxWidth: "80%" }}>
              <Text className="font-hud text-center text-[9.5px] font-semibold uppercase tracking-[1.2px] text-ar-dim">Nothing within {formatDistance(AR_VISIBLE_RADIUS_M)}</Text>
              <Text className="mt-0.5 text-center text-[10px] text-ar-faint">Head toward a pin on the map — it shows up here within {formatDistance(AR_VISIBLE_RADIUS_M)}, and you can capture it within {formatDistance(AR_CAPTURE_RADIUS)}.</Text>
            </Glass>
          ) : !target && !capturing && !digPin ? (
            <Pressable onPress={() => doCalibrate()} accessibilityLabel="Recalibrate direction" hitSlop={6}>
              <Glass style={{ borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, flexDirection: "row", alignItems: "center", gap: 5 }}>
                <Crosshair size={10} strokeWidth={2.4} color={c("ar-text-faint")} />
                <Text className="font-hud text-[8.5px] font-semibold uppercase tracking-[1.1px] text-ar-faint">Pins off? Face one and tap to recalibrate</Text>
              </Glass>
            </Pressable>
          ) : null}
        </View>
      </View>

      {shownHunt && (
        <HuntOverlay
          hunt={shownHunt}
          fix={fix}
          fresh={taken?.huntId === shownHunt.id ? taken.index : null}
          top={insetsTop + 100}
        />
      )}
      {mapButton && <HuntButton hunt={shownHunt} count={shownHunt ? here.length : liveHunts} fix={fix} bottom={Math.max(6, insetsBottom - 6) + 30} onOpen={openMap} />}
      {showMap && <HuntMapPanel hunt={shownHunt} others={here} fix={fix} cal={cal} onClose={closeMap} />}
      {/* Hunt only (right, halfway down; icon only): hide every pin that isn't a hunt piece. */}
      {pieces.size > 0 && !focusPinId && (
        <Pressable
          onPress={() => setHuntOnly((v) => !v)}
          accessibilityRole="switch"
          accessibilityState={{ checked: huntOnly }}
          accessibilityLabel="Show hunt pieces only"
          hitSlop={8}
          style={{ position: "absolute", right: 16, top: "50%", marginTop: -22, zIndex: 40 }}
        >
          <Glass
            style={{
              width: 44,
              height: 44,
              borderRadius: 22,
              alignItems: "center",
              justifyContent: "center",
              ...(huntOnly ? { borderColor: c("ar-green", 0.7), borderWidth: 1.5, backgroundColor: c("ar-green", 0.18) } : {}),
            }}
          >
            <Puzzle size={19} strokeWidth={2.4} color={huntOnly ? c("ar-green-hot") : c("ar-text-dim")} />
          </Glass>
        </Pressable>
      )}
      </>)}
      {finished && <HuntCompleteSheet hunt={finished} open onClose={() => setFinishedId(null)} />}

      {/* There before it's needed, once a pin here has a game: it opens without a wait. */}
      {(playing ?? pins.some((p) => p.game && !p.collected)) && <PinGame pin={playing} onWin={onWin} onClose={closeGame} />}

      {celebrating && (
        <CollectCelebration
          pin={celebrating}
          onDone={() => {
            const id = celebrating.id;
            setCelebrating(null);
            router.replace(`/collection/${id}`);
          }}
        />
      )}
    </View>
  );
}
