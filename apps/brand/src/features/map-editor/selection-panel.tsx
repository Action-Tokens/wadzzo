"use client";

import { X } from "lucide-react";

import { Button } from "@wadzzo/ui/poster/button";

import { PanelEmpty, PanelSection } from "./ui/panel";
import { useEditor } from "./state/editor-store";

/** The right panel for a selection (style layer, draw layer, feature, source). */
export function SelectionPanel() {
  const selection = useEditor((s) => s.selection);
  const select = useEditor((s) => s.select);
  if (selection.kind === null) return null;
  return (
    <PanelSection
      title={
        selection.kind === "layer" ? "Layer" : selection.kind === "source" ? "Source" : "Drawing"
      }
      actions={
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Deselect"
          onClick={() => select({ kind: null })}
        >
          <X />
        </Button>
      }
    >
      <p className="font-mono text-xs break-all">{selection.id}</p>
      <PanelEmpty>Properties for this selection come with the next editor phases.</PanelEmpty>
    </PanelSection>
  );
}
