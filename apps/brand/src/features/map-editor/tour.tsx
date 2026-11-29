"use client";

import { X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useState } from "react";

const SEEN_KEY = "wz-map-editor-tour-v1";

const STEPS = [
  {
    anchor: "sidebar",
    title: "Layers, Global and Data",
    body: "Layers lists what the map draws; click one to change it. Global holds light, terrain and fog. Data is where your own tilesets and GeoJSON live.",
  },
  {
    anchor: "draw",
    title: "Draw on the map",
    body: "Add points, lines, areas and text. The magnifier inspects what's under the pointer.",
  },
  {
    anchor: "theme",
    title: "Light and dark",
    body: "Every map has a light and a dark version; fans see the one matching their phone. Edit each here.",
  },
  {
    anchor: "ai",
    title: "Ask AI",
    body: 'Describe a look ("calm night colours", "brand orange roads") and review the changes before they apply.',
  },
  {
    anchor: "publish",
    title: "Publish when ready",
    body: "Edits save as a draft as you go. Publish puts them on the map fans see.",
  },
] as const;

/** Whether this browser has seen the tour (storage can be blocked: then it's never shown). */
function seen(): boolean {
  try {
    return window.localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return true;
  }
}
function markSeen() {
  try {
    window.localStorage.setItem(SEEN_KEY, "1");
  } catch {
    /* blocked storage: nothing to remember */
  }
}

/** Starts the tour again (Help → "Show the tour"). */
export function restartTour() {
  try {
    window.localStorage.removeItem(SEEN_KEY);
  } catch {
    /* ignore */
  }
  window.dispatchEvent(new Event("wz-tour"));
}

/**
 * The first-open tour: five cards pointing at the editor's main parts. Steps whose anchor isn't
 * on screen (a closed sidebar, a narrow window) are skipped.
 */
export function EditorTour() {
  const [step, setStep] = useState<number | null>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);

  useEffect(() => {
    const start = () => setStep(0);
    // After the map and panels have laid out.
    const t = setTimeout(() => {
      if (!seen()) start();
    }, 1200);
    window.addEventListener("wz-tour", start);
    return () => {
      clearTimeout(t);
      window.removeEventListener("wz-tour", start);
    };
  }, []);

  const finish = useCallback(() => {
    markSeen();
    setStep(null);
  }, []);

  // Find the step's anchor; skip forward past ones not shown.
  useLayoutEffect(() => {
    if (step === null) return;
    const find = () => {
      for (let i = step; i < STEPS.length; i++) {
        const el = document.querySelector(`[data-tour="${STEPS[i]!.anchor}"]`);
        const r = el?.getBoundingClientRect();
        if (r && r.width > 0) {
          if (i !== step) setStep(i);
          setRect(r);
          return;
        }
      }
      finish();
    };
    find();
    window.addEventListener("resize", find);
    return () => window.removeEventListener("resize", find);
  }, [step, finish]);

  useEffect(() => {
    if (step === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step, finish]);

  if (step === null || !rect) return null;
  const s = STEPS[step]!;
  const W = 300;
  const below = rect.bottom + 180 < window.innerHeight;
  const left = Math.min(
    Math.max(12, rect.left + rect.width / 2 - W / 2),
    window.innerWidth - W - 12,
  );
  // A wide, tall anchor (the sidebar) gets the card beside it.
  const beside = rect.height > 300;
  const pos = beside
    ? { left: rect.right + 12, top: rect.top + 60 }
    : below
      ? { left, top: rect.bottom + 12 }
      : { left, top: rect.top - 172 };
  const last = step === STEPS.length - 1;

  return (
    <div className="fixed inset-0 z-[60]" aria-live="polite">
      <div className="absolute inset-0" onClick={finish} />
      <div
        aria-hidden
        className="ring-primary pointer-events-none absolute rounded-lg shadow-[0_0_0_9999px_rgb(0_0_0/0.45)] ring-2 transition-all duration-300"
        style={{
          left: rect.left - 4,
          top: rect.top - 4,
          width: rect.width + 8,
          height: rect.height + 8,
        }}
      />
      <div
        role="dialog"
        aria-label={s.title}
        style={{ ...pos, width: W }}
        className="bg-card absolute rounded-xl border p-4 shadow-2xl"
      >
        <button
          type="button"
          aria-label="Close the tour"
          onClick={finish}
          className="hover:bg-foreground/5 absolute top-2 right-2 grid size-6 place-items-center rounded"
        >
          <X className="size-3.5" />
        </button>
        <p className="text-muted-foreground text-[11px] font-semibold">
          {step + 1} of {STEPS.length}
        </p>
        <h3 className="mt-0.5 text-sm font-bold">{s.title}</h3>
        <p className="text-muted-foreground mt-1 text-[13px] leading-snug">{s.body}</p>
        <div className="mt-3 flex items-center justify-between">
          <button
            type="button"
            onClick={finish}
            className="text-muted-foreground text-xs hover:underline"
          >
            Skip tour
          </button>
          <div className="flex gap-1.5">
            {step > 0 && (
              <button
                type="button"
                onClick={() => setStep(step - 1)}
                className="hover:bg-foreground/5 rounded-md border px-3 py-1 text-xs font-semibold"
              >
                Back
              </button>
            )}
            <button
              type="button"
              autoFocus
              onClick={() => (last ? finish() : setStep(step + 1))}
              className="bg-primary text-primary-foreground rounded-md px-3 py-1 text-xs font-semibold"
            >
              {last ? "Done" : "Next"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
