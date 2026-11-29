"use client";

import { del, get as idbGet, set as idbSet } from "idb-keyval";
import { useCallback, useEffect, useRef } from "react";

import type { MapDoc } from "@wadzzo/map-style";

import { api } from "~/utils/api";

import { isDirty, useEditor } from "./editor-store";

/**
 * Autosave (docs/map-editor §8.6): 1.5 s after the last change the draft is saved with its rev.
 * A stale rev is a conflict (the editor shows a dialog); a network failure retries. Every change
 * is also kept in IndexedDB, so a crash or closed tab doesn't lose it.
 */

export const AUTOSAVE_MS = 1500;
const RETRY_MS = 5000;

type CrashCopy = { doc: MapDoc; baseRev: number; at: number };
const crashKey = (mapId: string) => `wadzzo-map-editor:${mapId}`;

/** A crash copy newer than the server draft it was based on, if there is one. */
export async function readCrashCopy(mapId: string, serverRev: number, serverUpdatedAt: Date) {
  try {
    const copy = await idbGet<CrashCopy>(crashKey(mapId));
    if (copy && copy.baseRev === serverRev && copy.at > serverUpdatedAt.getTime()) return copy;
    if (copy) await del(crashKey(mapId));
  } catch {
    // IndexedDB blocked (private window): nothing to restore.
  }
  return null;
}

const isConflict = (e: unknown) =>
  (e as { data?: { code?: string } } | null)?.data?.code === "CONFLICT";
const isOffline = (e: unknown) =>
  typeof navigator !== "undefined" && !navigator.onLine
    ? true
    : !(e as { data?: unknown } | null)?.data;

export function useAutosave() {
  const save = api.maps.custom.saveDraft.useMutation();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef<Promise<void> | null>(null);

  const saveNow = useCallback(
    async (opts: { force?: boolean } = {}) => {
      if (inFlight.current) await inFlight.current;
      const s = useEditor.getState();
      if (!s.mapId || !s.doc || (!isDirty(s) && !opts.force)) return;
      const { mapId, doc, rev, version } = s;
      s.saving();
      const run = save
        .mutateAsync({ id: mapId, rev, doc, force: opts.force })
        .then(async (res) => {
          useEditor.getState().saved(res.rev, version);
          if (!isDirty(useEditor.getState())) await del(crashKey(mapId)).catch(() => undefined);
        })
        .catch((e: unknown) => {
          const state = isConflict(e) ? "conflict" : isOffline(e) ? "offline" : "error";
          useEditor.getState().saveFailed(state);
          if (state === "offline") {
            if (timer.current) clearTimeout(timer.current);
            timer.current = setTimeout(() => void saveNow(), RETRY_MS);
          }
        })
        .finally(() => {
          inFlight.current = null;
        });
      inFlight.current = run;
      await run;
    },
    [save],
  );

  // Debounced save + crash copy on every change.
  useEffect(
    () =>
      useEditor.subscribe((s, prev) => {
        if (s.version === prev.version || !s.mapId || !s.doc) return;
        if (isDirty(s)) {
          void idbSet(crashKey(s.mapId), {
            doc: s.doc,
            baseRev: s.rev,
            at: Date.now(),
          } satisfies CrashCopy).catch(() => undefined);
        }
        if (s.saveState === "conflict") return;
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => void saveNow(), AUTOSAVE_MS);
      }),
    [saveNow],
  );

  // Ask before leaving with unsaved changes.
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      const s = useEditor.getState();
      if (isDirty(s) || s.saveState === "saving") e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  return { saveNow, saving: save.isPending };
}
