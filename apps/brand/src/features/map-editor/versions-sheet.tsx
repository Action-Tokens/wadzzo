"use client";

import { format } from "date-fns";
import { useState } from "react";
import toast from "react-hot-toast";

import type { MapDoc } from "@wadzzo/map-style";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@wadzzo/ui/components/sheet";
import { Skeleton } from "@wadzzo/ui/patterns/skeleton";
import { Button } from "@wadzzo/ui/poster/button";
import { ConfirmDialog } from "@wadzzo/ui/poster/confirm-dialog";

import { api } from "~/utils/api";

import type { EditorMap } from "./editor";
import { useEditor } from "./state/editor-store";

/** Version history: every publish, newest first; "Restore" copies one into the draft. */
export function VersionsSheet({
  map,
  open,
  onOpenChange,
}: {
  map: EditorMap;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const utils = api.useUtils();
  const versions = api.maps.custom.versions.useQuery({ id: map.id }, { enabled: open });
  const [restoring, setRestoring] = useState<number | null>(null);
  const revert = api.maps.custom.revert.useMutation();

  const restore = async (version: number) => {
    try {
      await revert.mutateAsync({ id: map.id, version });
      const fresh = await utils.maps.custom.get.fetch({ id: map.id }, { staleTime: 0 });
      useEditor.getState().replace(fresh.draft, fresh.draftRev);
      toast.success(`Version ${version} is in the draft. Publish to make it public.`);
      setRestoring(null);
      onOpenChange(false);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't restore that version");
    }
  };

  return (
    <>
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent className="w-full sm:max-w-md">
          <SheetHeader>
            <SheetTitle>Version history</SheetTitle>
            <SheetDescription>The last 50 published versions are kept.</SheetDescription>
          </SheetHeader>
          <div className="space-y-2 overflow-y-auto px-4 pb-4">
            {versions.isLoading &&
              [0, 1, 2].map((i) => <Skeleton key={i} className="h-16 rounded-xl" />)}
            {versions.data?.length === 0 && (
              <p className="text-muted-foreground text-sm">Nothing published yet.</p>
            )}
            {versions.data?.map((v) => (
              <div key={v.version} className="flex items-start gap-3 rounded-xl border p-3">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold">
                    v{v.version}
                    {v.version === map.publishedVersion && map.published && (
                      <span className="text-primary ml-2 text-xs">current</span>
                    )}
                  </div>
                  <div className="text-muted-foreground text-xs">
                    {format(new Date(v.createdAt), "d MMM yyyy, HH:mm")}
                  </div>
                  {v.note && <p className="mt-1 text-sm">{v.note}</p>}
                </div>
                <Button size="sm" variant="outline" onClick={() => setRestoring(v.version)}>
                  Restore
                </Button>
              </div>
            ))}
          </div>
        </SheetContent>
      </Sheet>
      <ConfirmDialog
        open={restoring !== null}
        onOpenChange={(o) => !o && setRestoring(null)}
        title={`Restore v${restoring ?? ""}?`}
        description="It replaces the draft (undo history included). What viewers see doesn't change until you publish."
        confirmLabel="Restore"
        destructive={false}
        busy={revert.isPending}
        onConfirm={() => restoring !== null && void restore(restoring)}
      />
    </>
  );
}
