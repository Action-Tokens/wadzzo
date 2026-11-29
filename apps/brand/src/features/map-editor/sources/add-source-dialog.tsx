"use client";

import { useState } from "react";
import toast from "react-hot-toast";

import { addSource, makeSource, sourceIdProblem, type SourceInput } from "@wadzzo/map-style";
import { Label } from "@wadzzo/ui/components/label";
import { Button } from "@wadzzo/ui/poster/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@wadzzo/ui/poster/dialog";
import { Input } from "@wadzzo/ui/poster/fields";

import { useEditor } from "../state/editor-store";
import { addressProblem, applyToBoth, SourceFields } from "./source-form";

/** "+ Add source": a name and where its data comes from; added to light and dark. */
export function AddSourceDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const style = useEditor((s) => s.doc?.styles[s.theme]);
  const [id, setId] = useState("");
  const [input, setInput] = useState<SourceInput>({ kind: "vector", url: "" });
  const [host, setHost] = useState<string | null>(null);
  const idProblem = style && id ? sourceIdProblem(style, id.trim()) : null;
  const made = makeSource(input);
  const urlProblem = addressProblem(input, host);
  const ready = Boolean(id.trim()) && !idProblem && "spec" in made && !urlProblem;

  const add = () => {
    if (!ready || !("spec" in made)) return;
    const name = id.trim();
    applyToBoth((s) => addSource(s, name, made.spec));
    useEditor.getState().select({ kind: "source", id: name });
    toast.success(`Added ${name}`);
    onOpenChange(false);
    setId("");
    setInput({ kind: "vector", url: "" });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New source</DialogTitle>
          <DialogDescription>
            Data your layers can draw: a Mapbox tileset, or a GeoJSON file of your own.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="src-id">Name</Label>
            <Input
              id="src-id"
              value={id}
              placeholder="e.g. venues"
              maxLength={64}
              className="font-mono text-xs"
              onChange={(e) => setId(e.target.value)}
            />
            {idProblem && <p className="text-xs text-red-500">{idProblem}</p>}
          </div>
          <SourceFields value={input} onChange={setInput} onUploadedHost={setHost} />
          {input.url.trim() && (urlProblem ?? ("reason" in made ? made.reason : null)) && (
            <p className="text-xs text-red-500">
              {urlProblem ?? ("reason" in made ? made.reason : "")}
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={add} disabled={!ready}>
            Add source
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
