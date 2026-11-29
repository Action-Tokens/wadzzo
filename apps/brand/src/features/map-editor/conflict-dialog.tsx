"use client";

import { useState } from "react";
import toast from "react-hot-toast";

import type { MapDoc } from "@wadzzo/map-style";
import { Button } from "@wadzzo/ui/poster/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@wadzzo/ui/poster/dialog";

import { api } from "~/utils/api";

import { useEditor } from "./state/editor-store";

/**
 * Someone else saved the map since it was opened (docs/map-editor P5): reload theirs, or
 * overwrite it with this one.
 */
export function ConflictDialog({
  mapId,
  saveNow,
}: {
  mapId: string;
  saveNow: (opts?: { force?: boolean }) => Promise<void>;
}) {
  const open = useEditor((s) => s.saveState === "conflict");
  const utils = api.useUtils();
  const [busy, setBusy] = useState(false);

  const reload = async () => {
    setBusy(true);
    try {
      const fresh = await utils.maps.custom.get.fetch({ id: mapId }, { staleTime: 0 });
      useEditor.getState().replace(fresh.draft, fresh.draftRev);
      toast.success("Loaded the latest version");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't load the map");
    } finally {
      setBusy(false);
    }
  };

  const overwrite = async () => {
    setBusy(true);
    try {
      await saveNow({ force: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open}>
      <DialogContent showCloseButton={false} onEscapeKeyDown={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>Saved somewhere else</DialogTitle>
          <DialogDescription>
            Someone (or you, in another tab) saved this map after you opened it. Load their version,
            or keep yours and replace theirs.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={() => void reload()}>
            Load theirs
          </Button>
          <Button variant="destructive" disabled={busy} onClick={() => void overwrite()}>
            Keep mine
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
