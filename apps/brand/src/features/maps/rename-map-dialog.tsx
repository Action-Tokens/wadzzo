"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";
import toast from "react-hot-toast";

import { Label } from "@wadzzo/ui/components/label";
import { Button } from "@wadzzo/ui/poster/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@wadzzo/ui/poster/dialog";
import { Input, Textarea } from "@wadzzo/ui/poster/fields";

import { api } from "~/utils/api";

import type { MapSummary } from "./maps-page";

export function RenameMapDialog({
  map,
  open,
  onOpenChange,
}: {
  map: MapSummary;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {/* Mounted per open so the fields start from the map's current values. */}
        {open && <RenameForm map={map} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function RenameForm({ map, onDone }: { map: MapSummary; onDone: () => void }) {
  const utils = api.useUtils();
  const [name, setName] = useState(map.name);
  const [description, setDescription] = useState(map.description ?? "");
  const rename = api.maps.custom.rename.useMutation({
    onSuccess: async () => {
      await utils.maps.custom.list.invalidate();
      onDone();
    },
    onError: (e) => toast.error(e.message),
  });
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!name.trim()) return;
        rename.mutate({ id: map.id, name: name.trim(), description: description.trim() || null });
      }}
    >
      <DialogHeader>
        <DialogTitle>Rename map</DialogTitle>
      </DialogHeader>
      <div className="mt-4 space-y-2">
        <Label htmlFor="rename-map-name">Name</Label>
        <Input
          id="rename-map-name"
          value={name}
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <div className="mt-4 space-y-2">
        <Label htmlFor="rename-map-description">Description</Label>
        <Textarea
          id="rename-map-description"
          value={description}
          maxLength={500}
          rows={3}
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>
      <DialogFooter className="mt-5">
        <Button type="button" variant="outline" onClick={onDone}>
          Cancel
        </Button>
        <Button type="submit" disabled={!name.trim() || rename.isPending}>
          {rename.isPending && <Loader2 className="animate-spin" />} Save
        </Button>
      </DialogFooter>
    </form>
  );
}
