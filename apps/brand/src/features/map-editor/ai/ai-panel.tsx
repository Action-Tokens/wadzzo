"use client";

import type mapboxgl from "mapbox-gl";
import { produce } from "immer";
import { Check, ChevronDown, Loader2, Sparkles, X } from "lucide-react";
import { useCallback, useEffect, useEffectEvent, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import toast from "react-hot-toast";

import type { AgentStep, MapStylePlan, MapStyleResult, StyleEdit } from "@wadzzo/agent-contract";
import {
  applyStyleEdit,
  editLabel,
  groupEditsForReview,
  planGroupNames,
  qualityCheckable,
  qualityIssues,
  type MapDoc,
  type QualityIssue,
  type Theme,
} from "@wadzzo/map-style";
import { cn } from "@wadzzo/ui/lib/cn";

import { api } from "~/utils/api";

import { isTerrainBlocked, TERRAIN_BLOCKED_NOTE } from "../map-canvas";
import { isDirty, useEditor } from "../state/editor-store";
import { MoodChips, PaletteInput, ScopePicker } from "./ai-inputs";
import { EditReview } from "./edit-review";
import { PlanCard } from "./plan-card";
import { QualityCard } from "./quality-card";

const EXAMPLES = [
  "Make the water a deep navy blue",
  "Give the map a calm night look",
  "Hide shop and restaurant icons",
  "Use Roboto for all labels",
  "Make roads thicker when zoomed in",
  "Add 3D terrain and a soft fog",
];

/** How often to check on a running request, so the steps feel live. */
const POLL_MS = 700;
/** Give up after this long (the worker may be down or busy); the job itself may still finish. */
const GIVE_UP_MS = 3 * 60_000;

/** A plan this small runs straight away; bigger ones are shown for review first. */
const AUTO_RUN_PARTS = 2;

/**
 * "plan": working out the parts; "edit" (or unset, from before plans): making the edits; "look":
 * the AI looking at a picture of the preview.
 */
type Run = {
  jobId: string;
  theme: Theme;
  prompt: string;
  startedAt: number;
  kind?: "plan" | "edit" | "look";
} & Inputs;

/**
 * What the person gave besides the words, kept with the request through plan and edits; `label`
 * is what the thread shows instead of the prompt ("Same on the dark map").
 */
type Inputs = { palette?: string[]; scope?: string[]; label?: string };

/** A finished turn of the conversation, kept while the panel is open. */
type Turn = {
  id: string;
  prompt: string;
  /** Shown instead of the prompt (a request the panel wrote, like "Same on the dark map"). */
  label?: string;
  summary: string;
  state: "applied" | "discarded" | "reverted";
  count: number;
  theme: Theme;
  /** The doc right after applying: while it's still the current doc, "Revert" is a plain undo. */
  after: MapDoc | null;
  /** The doc just before applying, to hand "Revert" back to the turn before after an undo. */
  before: MapDoc | null;
};

/** How many applied turns the AI is told about for follow-ups. */
const HISTORY_TURNS = 3;
const FOLLOW_UPS = ["A bit darker", "A bit brighter", "Less saturated", "More contrast"];

type Planned = {
  jobId: string;
  theme: Theme;
  prompt: string;
  plan: MapStylePlan;
  auto: boolean;
} & Inputs;

/** The running request, kept for this tab so a reload picks it back up (it used a generation). */
const runKey = (mapId: string) => `wadzzo-map-ai:${mapId}`;

function loadRun(mapId: string): Run | null {
  try {
    const raw = sessionStorage.getItem(runKey(mapId));
    return raw ? (JSON.parse(raw) as Run) : null;
  } catch {
    return null;
  }
}

function storeRun(mapId: string, run: Run | null) {
  try {
    if (run) sessionStorage.setItem(runKey(mapId), JSON.stringify(run));
    else sessionStorage.removeItem(runKey(mapId));
  } catch {
    // Storage blocked: a reload just loses the request.
  }
}

/** Longest side of the picture the AI looks at (its detailed view works in 512px tiles). */
const LOOK_PX = 1024;

/** A JPEG of the map as drawn, once the preview has reached it and finished drawing. */
async function snapshot(map: mapboxgl.Map): Promise<string> {
  // Let React hand the preview to the map, then wait for the map to finish drawing it.
  await new Promise((r) => setTimeout(r, 300));
  await new Promise<void>((resolve) => {
    const done = () => resolve();
    map.once("idle", done);
    map.triggerRepaint();
    setTimeout(done, 8000);
  });
  // The map keeps its drawing buffer (preserveDrawingBuffer), so it can be copied.
  const src = map.getCanvas();
  const k = Math.min(1, LOOK_PX / Math.max(src.width, src.height));
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(src.width * k));
  out.height = Math.max(1, Math.round(src.height * k));
  out.getContext("2d")?.drawImage(src, 0, 0, out.width, out.height);
  return out.toDataURL("image/jpeg", 0.85);
}

/** What a setProperty edit sets (a later one on the same thing replaces it). */
const propertyKey = (e: StyleEdit) =>
  e.op === "setProperty" ? `${e.layer}|${e.kind}|${e.name}` : null;

const isNotFound = (e: unknown) =>
  typeof e === "object" &&
  e !== null &&
  "data" in e &&
  (e as { data?: { code?: string } }).data?.code === "NOT_FOUND";

function Steps({ steps }: { steps: AgentStep[] }) {
  return (
    <ol className="space-y-1.5">
      {steps.map((s) => (
        <li key={s.id} className="flex items-start gap-2 text-xs">
          {s.status === "running" ? (
            <Loader2 className="text-primary mt-0.5 size-3.5 shrink-0 animate-spin" />
          ) : s.status === "done" ? (
            <Check className="mt-0.5 size-3.5 shrink-0 text-emerald-600" />
          ) : (
            <X className="mt-0.5 size-3.5 shrink-0 text-red-500" />
          )}
          <span>
            {s.label}
            {s.detail && <span className="text-muted-foreground"> · {s.detail}</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

/**
 * "Ask AI" in the map editor: describe a change in words; the worker proposes style edits
 * (checked against the map), and the person picks which to apply, as one undo step.
 */
/**
 * Floating on the map while AI changes are under review: says the map shows a preview and flips
 * between the map as it is (Before) and with the ticked changes (After).
 */
function PreviewPill({
  map,
  count,
  before,
  onBefore,
}: {
  map: mapboxgl.Map;
  count: number;
  before: boolean;
  onBefore: (before: boolean) => void;
}) {
  return createPortal(
    <div
      role="group"
      aria-label="AI preview"
      className="bg-card/95 absolute bottom-10 left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rounded-full border py-1 pr-1 pl-3 text-xs shadow-lg backdrop-blur"
    >
      <Sparkles className="text-primary size-3.5" />
      <span className="font-semibold">
        {before ? "The map as it is" : `Previewing ${count} change${count === 1 ? "" : "s"}`}
      </span>
      <span className="text-muted-foreground">· not applied yet</span>
      <div role="radiogroup" aria-label="Compare" className="bg-surface-2 flex rounded-full p-0.5">
        {(
          [
            ["Before", true],
            ["After", false],
          ] as const
        ).map(([label, value]) => (
          <button
            key={label}
            type="button"
            role="radio"
            aria-checked={before === value}
            onClick={() => onBefore(value)}
            className={cn(
              "rounded-full px-2.5 py-0.5 font-semibold",
              before === value ? "bg-foreground text-background" : "text-muted-foreground",
            )}
          >
            {label}
          </button>
        ))}
      </div>
    </div>,
    map.getContainer(),
  );
}

export function AiPanel({
  mapId,
  mapInstance,
  open,
  saveNow,
  onClose,
}: {
  mapId: string;
  mapInstance: mapboxgl.Map | null;
  /** The panel stays mounted while closed; the preview only shows while it's open. */
  open: boolean;
  saveNow: () => Promise<void>;
  onClose: () => void;
}) {
  const theme = useEditor((s) => s.theme);
  const doc = useEditor((s) => s.doc);
  const [prompt, setPrompt] = useState("");
  // The editor renders only in the browser (ssr: false), so storage can be read here.
  const [run, setRunState] = useState<Run | null>(() => loadRun(mapId));
  const setRun = useCallback(
    (next: Run | null) => {
      storeRun(mapId, next);
      setRunState(next);
    },
    [mapId],
  );
  const [steps, setSteps] = useState<AgentStep[]>([]);
  const [result, setResult] = useState<
    (MapStyleResult & { theme: Theme; prompt: string; label?: string }) | null
  >(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  /** The request being sent, for the bubble while the map saves (before there's a run). */
  const [sending, setSending] = useState<string | null>(null);
  const [palette, setPalette] = useState<string[]>([]);
  const [scope, setScope] = useState<string[]>([]);
  /** Turns already asked for on the other theme too. */
  const [mirrored, setMirrored] = useState<ReadonlySet<string>>(new Set());
  const [asking, setAsking] = useState<{ prompt: string; text: string; options: string[] } | null>(
    null,
  );
  const [keep, setKeep] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [showSkipped, setShowSkipped] = useState(false);
  const [before, setBefore] = useState(false);
  const [planned, setPlanned] = useState<Planned | null>(null);
  const utils = api.useUtils();
  const ask = api.maps.custom.aiEdit.useMutation();
  const askPlan = api.maps.custom.aiPlan.useMutation();
  const askLook = api.maps.custom.aiLook.useMutation();
  /** Taking the picture for the AI to look at (before its run starts). */
  const [capturing, setCapturing] = useState(false);

  const busy = preparing || capturing || Boolean(run);
  const looking = capturing || run?.kind === "look";
  const chosen = result ? result.edits.filter((e) => keep.has(e.id)) : [];
  // Grouped against the map as it is (not the preview), so "before" is what's there now.
  const groups = useMemo(() => (doc ? planGroupNames(doc.styles[theme]) : []), [doc, theme]);
  const reviewGroups = useMemo(
    () => (result && doc ? groupEditsForReview(doc.styles[result.theme], result.edits) : []),
    [result, doc],
  );

  // The map with the ticked changes (on top of the current doc). Recomputed when the doc
  // changes too, so edits made meanwhile stay visible.
  const previewDoc = useMemo(
    () =>
      result && doc && chosen.length
        ? produce(doc, (d) => {
            for (const { edit } of chosen) applyStyleEdit(d.styles[result.theme], edit);
          })
        : null,
    // `chosen` follows result + keep.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [result, keep, doc],
  );
  // What the ticked changes do to readability and to the parts standing apart.
  const issues = useMemo(
    () =>
      result && doc && previewDoc
        ? qualityIssues(doc.styles[result.theme], previewDoc.styles[result.theme])
        : [],
    [result, doc, previewDoc],
  );
  // The map shows the preview until the changes are applied or dropped.
  useEffect(() => {
    useEditor.getState().setPreview(open && !before ? previewDoc : null);
  }, [previewDoc, open, before]);
  useEffect(() => () => useEditor.getState().setPreview(null), []);

  /** The worker reads the saved draft: save what's on screen first. False when that failed. */
  const saved = async () => {
    await saveNow();
    if (!isDirty(useEditor.getState())) return true;
    setError("Couldn't save the map first, so the AI would see an old version. Try again.");
    return false;
  };

  /**
   * Step one: plan the request (its parts), shown for review unless it's small. `also` is a turn
   * applied just now (not in `turns` yet), for the history.
   */
  const send = async (text = prompt, on: Theme = theme, label?: string, also?: Turn) => {
    // Typing after the AI asked a question answers it: the detail joins the original request.
    const q = asking && text === prompt ? `${asking.prompt}. ${text.trim()}` : text.trim();
    if (!text.trim() || busy) return;
    setError(null);
    setResult(null);
    setPlanned(null);
    setAsking(null);
    setSteps([]);
    setPreparing(true);
    setSending(label ?? q);
    try {
      if (!(await saved())) return;
      const history = [...turns, ...(also ? [also] : [])]
        .filter((t) => t.state === "applied")
        .slice(-HISTORY_TURNS)
        .map((t) => ({ prompt: t.prompt.slice(0, 600), summary: t.summary.slice(0, 600) }));
      // Only groups this map has (the scope may be from the other theme's style).
      const extra = {
        ...(palette.length ? { palette } : {}),
        ...(scope.some((g) => groups.includes(g))
          ? { scope: scope.filter((g) => groups.includes(g)) }
          : {}),
      };
      const { jobId } = await askPlan.mutateAsync({
        id: mapId,
        theme: on,
        prompt: q,
        ...(history.length ? { history } : {}),
        ...extra,
      });
      setRun({
        jobId,
        theme: on,
        prompt: q,
        startedAt: Date.now(),
        kind: "plan",
        ...extra,
        ...(label ? { label } : {}),
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "The AI couldn't start. Try again.");
    } finally {
      setPreparing(false);
      setSending(null);
    }
  };

  /** Step two: make the edits for the plan (as the person left it), part by part. */
  const runPlan = async (from: Planned, plan: MapStylePlan) => {
    setPlanned(null);
    setError(null);
    setSteps([]);
    setPreparing(true);
    setSending(from.label ?? from.prompt);
    try {
      if (!(await saved())) return;
      const { jobId } = await ask.mutateAsync({
        id: mapId,
        theme: from.theme,
        prompt: from.prompt,
        planJobId: from.jobId,
        plan,
        ...(from.palette?.length ? { palette: from.palette } : {}),
        ...(from.scope?.length ? { scope: from.scope } : {}),
      });
      setRun({
        jobId,
        theme: from.theme,
        prompt: from.prompt,
        startedAt: Date.now(),
        kind: "edit",
        palette: from.palette,
        scope: from.scope,
        label: from.label,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "The AI couldn't start. Try again.");
    } finally {
      setPreparing(false);
      setSending(null);
    }
  };

  // The poll starts small plans (an effect event: always the latest runPlan).
  const startPlan = useEffectEvent((next: Planned, plan: MapStylePlan) => void runPlan(next, plan));

  // Follow a running request until it finishes.
  useEffect(() => {
    if (!run) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      try {
        const data = await utils.client.maps.custom.aiPoll.query({ jobId: run.jobId });
        if (stopped) return;
        setSteps(data.steps);
        if (data.status === "completed" && run.kind === "look") {
          const look = data.result?.look;
          // Kept with the changes it looked at (gone if they were applied or dropped meanwhile).
          setResult((r) => (r && look && r.prompt === run.prompt ? { ...r, look } : r));
          setRun(null);
          return;
        }
        if (data.status === "completed" && data.result?.question && run.kind === "plan") {
          const { text, options } = data.result.question;
          setAsking({ prompt: run.prompt, text, options });
          setPrompt("");
          setRun(null);
          return;
        }
        if (data.status === "completed" && data.result?.plan && run.kind === "plan") {
          const { plan } = data.result;
          const next: Planned = {
            jobId: run.jobId,
            theme: run.theme,
            prompt: run.prompt,
            plan,
            auto: plan.parts.length <= AUTO_RUN_PARTS,
            palette: run.palette,
            scope: run.scope,
            label: run.label,
          };
          setRun(null);
          // Small plans don't need a review.
          if (next.auto) startPlan(next, plan);
          else setPlanned(next);
          return;
        }
        if (data.status === "completed" && data.result) {
          setResult({ ...data.result, theme: run.theme, prompt: run.prompt, label: run.label });
          setKeep(new Set(data.result.edits.map((e) => e.id)));
          setBefore(false);
          // Show the preview on the theme it was made for.
          if (useEditor.getState().theme !== run.theme) useEditor.getState().setTheme(run.theme);
          setRun(null);
          return;
        }
        if (data.status === "failed" || data.status === "cancelled") {
          setError(data.error ?? "The AI couldn't finish that. Try again.");
          setRun(null);
          return;
        }
        if (Date.now() - run.startedAt > GIVE_UP_MS) {
          setError("The AI is taking too long. Try again in a few minutes.");
          setRun(null);
          return;
        }
      } catch (e) {
        if (stopped) return;
        // A network blip or a deploy: keep trying until the deadline. A missing job is final.
        if (isNotFound(e) || Date.now() - run.startedAt > GIVE_UP_MS) {
          setError("Lost track of the request. Try again.");
          setRun(null);
          return;
        }
      }
      timer = setTimeout(() => void tick(), POLL_MS);
    };
    void tick();
    return () => {
      stopped = true;
      if (timer) clearTimeout(timer);
    };
  }, [run, utils, setRun]);

  /** Adds a check's fix to the changes, in place of the AI's own edits to the same things. */
  const fixIssue = (issue: QualityIssue) => {
    if (!result) return;
    const fixed = new Set(issue.fix.map(propertyKey));
    const dropped = result.edits.filter((e) => fixed.has(propertyKey(e.edit)));
    const added = issue.fix.map((edit) => ({
      id: crypto.randomUUID().slice(0, 8),
      label: editLabel(edit),
      edit,
    }));
    // A look at the old preview no longer applies.
    setResult({
      ...result,
      look: undefined,
      edits: [...result.edits.filter((e) => !dropped.includes(e)), ...added],
    });
    setKeep((k) => {
      const next = new Set(k);
      for (const d of dropped) next.delete(d.id);
      for (const a of added) next.add(a.id);
      return next;
    });
  };

  /** The snapshot check: a picture of the preview, for the AI to look at (one generation). */
  const lookAtIt = async () => {
    if (!result || !mapInstance || busy) return;
    setError(null);
    setBefore(false);
    if (useEditor.getState().theme !== result.theme) useEditor.getState().setTheme(result.theme);
    setCapturing(true);
    try {
      const image = await snapshot(mapInstance);
      const { jobId } = await askLook.mutateAsync({
        id: mapId,
        theme: result.theme,
        prompt: result.prompt,
        image,
      });
      setRun({
        jobId,
        theme: result.theme,
        prompt: result.prompt,
        startedAt: Date.now(),
        kind: "look",
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "The AI couldn't look at the map. Try again.");
    } finally {
      setCapturing(false);
    }
  };

  const apply = (): Turn | null => {
    if (!result || !chosen.length) return null;
    let failed = 0;
    const before = useEditor.getState().doc;
    useEditor.getState().apply((d) => {
      for (const { edit } of chosen) if (applyStyleEdit(d.styles[result.theme], edit)) failed++;
    });
    const after = useEditor.getState().doc;
    if (result.theme !== useEditor.getState().theme) useEditor.getState().setTheme(result.theme);
    const done = chosen.length - failed;
    toast.success(`Applied ${done} change${done === 1 ? "" : "s"}. ⌘Z undoes them.`);
    if (failed) toast.error(`${failed} no longer fit the map (it changed meanwhile).`);
    const turn: Turn = {
      id: crypto.randomUUID(),
      prompt: result.prompt,
      label: result.label,
      summary: result.summary,
      state: "applied",
      count: done,
      theme: result.theme,
      after,
      before,
    };
    setTurns((t) => [...t, turn]);
    setResult(null);
    setPrompt("");
    return turn;
  };

  const discard = () => {
    if (result)
      setTurns((t) => [
        ...t,
        {
          id: crypto.randomUUID(),
          prompt: result.prompt,
          label: result.label,
          summary: result.summary,
          state: "discarded",
          count: 0,
          theme: result.theme,
          after: null,
          before: null,
        },
      ]);
    setResult(null);
  };

  /** Undoes a turn while nothing else has changed the map since (it is then exactly ⌘Z). */
  const revert = (turn: Turn) => {
    if (useEditor.getState().doc !== turn.after) return;
    useEditor.getState().undo();
    // Undo rebuilds the doc, so the turn applied just before this one gets the new doc: it can
    // be reverted next, as ⌘Z would.
    const now = useEditor.getState().doc;
    setTurns((t) =>
      t.map((x) =>
        x.id === turn.id
          ? { ...x, state: "reverted" }
          : x.state === "applied" && x.after === turn.before
            ? { ...x, after: now }
            : x,
      ),
    );
  };

  return (
    <aside
      aria-label="Ask AI"
      className="bg-card flex w-80 shrink-0 flex-col border-l shadow-[-4px_0_12px_-8px_rgb(0_0_0/0.25)]"
    >
      <div className="flex h-11 shrink-0 items-center gap-2 border-b px-3">
        <Sparkles className="text-primary size-4" />
        <h2 className="flex-1 text-sm font-bold">Ask AI</h2>
        <button
          type="button"
          aria-label="Close Ask AI"
          onClick={onClose}
          className="hover:bg-foreground/5 grid size-7 place-items-center rounded-md"
        >
          <X className="size-4" />
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
        {turns.length > 0 && (
          <ol aria-label="Conversation" className="space-y-2">
            {turns.map((t, i) => {
              const latest = i === turns.length - 1;
              const canRevert = t.state === "applied" && t.after === doc;
              return (
                <li key={t.id} className="space-y-1">
                  <p className="bg-surface-2 ml-6 rounded-lg rounded-tr-sm px-2.5 py-1.5 text-xs">
                    {t.label ?? t.prompt}
                  </p>
                  <div className="mr-2 space-y-1 text-xs">
                    <p
                      className={cn(
                        "leading-relaxed",
                        t.state !== "applied" && "text-muted-foreground",
                      )}
                    >
                      {t.summary}
                    </p>
                    <p className="text-muted-foreground flex items-center gap-2 text-[11px]">
                      {t.state === "applied" && (
                        <>
                          <Check className="size-3 text-emerald-600" />
                          Applied {t.count} change{t.count === 1 ? "" : "s"}
                          {canRevert ? (
                            <button
                              type="button"
                              onClick={() => revert(t)}
                              className="text-primary font-semibold hover:underline"
                            >
                              Revert
                            </button>
                          ) : (
                            latest && <span>· changed since, use ⌘Z</span>
                          )}
                          {latest && !t.label && !busy && !result && !mirrored.has(t.id) && (
                            <button
                              type="button"
                              onClick={() => {
                                const other = t.theme === "light" ? "dark" : "light";
                                setMirrored((m) => new Set(m).add(t.id));
                                void send(
                                  `${t.prompt} (now on the ${other} map, matching what was done on the ${t.theme} map, with colours that suit a ${other} map)`,
                                  other,
                                  `Same on the ${other} map`,
                                );
                              }}
                              className="text-primary ml-auto font-semibold hover:underline"
                            >
                              Same on {t.theme === "light" ? "dark" : "light"}
                            </button>
                          )}
                        </>
                      )}
                      {t.state === "discarded" && "Not applied"}
                      {t.state === "reverted" && "Reverted"}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        )}

        {asking && !busy && (
          <div className="space-y-2 rounded-lg border p-3">
            <p className="text-muted-foreground text-xs">“{asking.prompt}”</p>
            <p className="text-sm font-semibold">{asking.text}</p>
            <div className="flex flex-wrap gap-1.5">
              {asking.options.map((o) => (
                <button
                  key={o}
                  type="button"
                  onClick={() => void send(`${asking.prompt}. ${o}`)}
                  className="hover:bg-foreground/5 rounded-full border px-2.5 py-1 text-left text-[11px]"
                >
                  {o}
                </button>
              ))}
            </div>
            <p className="text-muted-foreground text-[11px]">Or type more detail below.</p>
          </div>
        )}

        {planned && !planned.auto && !busy && (
          <PlanCard
            key={planned.jobId}
            prompt={planned.prompt}
            plan={planned.plan}
            onRun={(plan) => void runPlan(planned, plan)}
            onCancel={() => setPlanned(null)}
          />
        )}

        {!result && !busy && !planned && !asking && !turns.length && (
          <div className="space-y-2">
            <p className="text-muted-foreground text-xs leading-relaxed">
              Say how the <b className="text-foreground">{theme}</b> map should look. You&apos;ll
              see the changes before anything is applied.
            </p>
            <MoodChips onPick={setPrompt} />
            <p className="text-muted-foreground pt-1 text-[11px] font-semibold tracking-wide uppercase">
              Or try
            </p>
            <div className="flex flex-wrap gap-1.5">
              {EXAMPLES.map((x) => (
                <button
                  key={x}
                  type="button"
                  onClick={() => setPrompt(x)}
                  className="hover:bg-foreground/5 rounded-full border px-2.5 py-1 text-left text-[11px]"
                >
                  {x}
                </button>
              ))}
            </div>
          </div>
        )}

        {busy && !looking && (
          <div className="space-y-2 rounded-lg border p-3">
            <p className="text-xs font-semibold">
              “{run?.label ?? run?.prompt ?? sending ?? prompt}”
            </p>
            {steps.length ? (
              <Steps steps={steps} />
            ) : (
              <p className="text-muted-foreground flex items-center gap-2 text-xs">
                <Loader2 className="size-3.5 animate-spin" />
                {preparing ? "Saving the map…" : "Waiting for the AI…"}
              </p>
            )}
          </div>
        )}

        {!result && !busy && !planned && !asking && turns.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {FOLLOW_UPS.map((x) => (
              <button
                key={x}
                type="button"
                onClick={() => setPrompt(x)}
                className="hover:bg-foreground/5 rounded-full border px-2.5 py-1 text-[11px]"
              >
                {x}
              </button>
            ))}
          </div>
        )}

        {error && (
          <p role="alert" className="rounded-md bg-red-500/10 p-2 text-xs text-red-600">
            {error}
          </p>
        )}

        {result && (
          <div className="space-y-3">
            {turns.length > 0 && (
              <p className="bg-surface-2 ml-6 rounded-lg rounded-tr-sm px-2.5 py-1.5 text-xs">
                {result.label ?? result.prompt}
              </p>
            )}
            {result.edits.length > 0 ? (
              <div className="space-y-1.5">
                <p className="text-sm leading-relaxed">{result.summary}</p>
                <p className="text-muted-foreground text-[11px] leading-snug">
                  The map shows the ticked changes. Untick any you don&apos;t want, then Apply.
                </p>
              </div>
            ) : result.skipped.length > 0 ? (
              // The summary describes changes that all failed the checks: don't claim them.
              <p role="alert" className="text-sm leading-relaxed">
                The AI&apos;s changes didn&apos;t fit this map, so nothing can be applied. Ask
                again, or say it another way.
              </p>
            ) : (
              <div className="space-y-1">
                <p className="text-sm font-semibold">Nothing to change on this map.</p>
                <p className="text-sm leading-relaxed">{result.summary}</p>
              </div>
            )}
            {result.edits.length > 0 ? (
              <>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-muted-foreground font-semibold tracking-wide uppercase">
                    Changes to the {result.theme} map
                  </span>
                  <button
                    type="button"
                    className="text-primary font-semibold hover:underline"
                    onClick={() =>
                      setKeep(
                        keep.size === result.edits.length
                          ? new Set()
                          : new Set(result.edits.map((e) => e.id)),
                      )
                    }
                  >
                    {keep.size === result.edits.length ? "None" : "All"}
                  </button>
                </div>
                <EditReview
                  key={result.edits.map((e) => e.id).join()}
                  groups={reviewGroups}
                  keep={keep}
                  onKeep={setKeep}
                  onSelectLayer={(id) => useEditor.getState().select({ kind: "layer", id })}
                />
                {isTerrainBlocked(mapInstance) &&
                  result.edits.some(
                    (e) => e.edit.op === "setRoot" && e.edit.key === "terrain" && e.edit.value,
                  ) && (
                    <p className="rounded-md bg-amber-500/15 p-2 text-[11px] leading-snug">
                      {TERRAIN_BLOCKED_NOTE}
                    </p>
                  )}
                {chosen.length > 0 && doc && (
                  <QualityCard
                    checkable={qualityCheckable(doc.styles[result.theme])}
                    issues={issues}
                    onFix={fixIssue}
                    look={result.look}
                    looking={looking}
                    onLook={() => void lookAtIt()}
                    onFollow={(ask) => {
                      const turn = apply();
                      if (turn) void send(ask, turn.theme, undefined, turn);
                    }}
                  />
                )}
              </>
            ) : null}
            {result.skipped.length > 0 && (
              <div>
                <button
                  type="button"
                  aria-expanded={showSkipped}
                  onClick={() => setShowSkipped((s) => !s)}
                  className="text-muted-foreground flex items-center gap-1 text-[11px] font-semibold"
                >
                  <ChevronDown
                    className={cn("size-3 transition-transform", !showSkipped && "-rotate-90")}
                  />
                  {result.skipped.length} left out (didn&apos;t fit the map)
                </button>
                {showSkipped && (
                  <ul className="text-muted-foreground mt-1 space-y-1 text-[11px]">
                    {result.skipped.map((s, i) => (
                      <li key={i}>
                        <span className="font-mono">{s.label}</span>: {s.reason}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <div className="flex gap-2">
              {result.edits.length > 0 ? (
                <button
                  type="button"
                  disabled={!keep.size}
                  onClick={() => apply()}
                  className="bg-primary text-primary-foreground flex-1 rounded-md px-3 py-1.5 text-xs font-semibold disabled:opacity-40"
                >
                  Apply {keep.size} change{keep.size === 1 ? "" : "s"}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void send()}
                  className="bg-primary text-primary-foreground flex-1 rounded-md px-3 py-1.5 text-xs font-semibold"
                >
                  Ask again
                </button>
              )}
              <button
                type="button"
                onClick={discard}
                className="hover:bg-foreground/5 rounded-md border px-3 py-1.5 text-xs font-semibold"
              >
                Discard
              </button>
            </div>
          </div>
        )}
      </div>

      <form
        className="shrink-0 space-y-2 border-t p-3"
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <div className="flex items-center gap-2">
          <ScopePicker groups={groups} scope={scope} onChange={setScope} disabled={busy} />
        </div>
        <PaletteInput palette={palette} onChange={setPalette} disabled={busy} />
        <textarea
          aria-label="What should change?"
          placeholder={
            turns.length
              ? "Tweak it, e.g. a bit darker"
              : "e.g. Make parks brighter green and hide bus stops"
          }
          value={prompt}
          maxLength={2000}
          rows={3}
          disabled={busy}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              void send();
            }
          }}
          className="bg-surface-2 focus:border-primary w-full resize-none rounded-md border border-transparent p-2 text-xs focus:outline-none disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={busy || !prompt.trim()}
          className="bg-foreground text-background flex w-full items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold disabled:opacity-40"
        >
          {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />}
          {busy ? "Working…" : "Ask"}
          {!busy && <span className="text-[10px] opacity-60">⌘↵</span>}
        </button>
      </form>
      {mapInstance && open && result && chosen.length > 0 && (
        <PreviewPill map={mapInstance} count={chosen.length} before={before} onBefore={setBefore} />
      )}
    </aside>
  );
}
