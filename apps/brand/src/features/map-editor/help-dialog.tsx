"use client";

import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@wadzzo/ui/poster/dialog";

import { restartTour } from "./tour";

const SHORTCUTS: [string, string][] = [
  ["⌘ S", "Save now"],
  ["⌘ Z / ⌘ ⇧ Z", "Undo / redo"],
  ["⌘ D", "Duplicate the selected drawing"],
  ["Esc", "Stop drawing, then clear the selection"],
  ["V", "Select tool"],
  ["P · L · A · C · T", "Point, line, area, circle, text"],
  ["I", "Inspect what's drawn under the pointer"],
  ["Delete / Backspace", "Delete the selected drawing"],
  ["[", "Show or hide the sidebar"],
  ["]", "Show or hide the properties panel"],
  ["⌘ /", "This list"],
];

/** Help (top bar, ⌘/): how the editor works and its keyboard shortcuts. */
export function HelpDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Editing a map</DialogTitle>
        </DialogHeader>
        <ul className="text-muted-foreground list-disc space-y-1 pl-4 text-sm">
          <li>Layers lists what the map draws. Click one to change it in the panel beside it.</li>
          <li>Imports at the bottom is the basemap: its colours, lighting and labels.</li>
          <li>
            Light and Dark are two versions of the map; fans see the one matching their theme.
          </li>
          <li>Data lists where layers get their data: Mapbox tilesets or your GeoJSON files.</li>
          <li>Changes save as you go. Publish puts them on the map fans see.</li>
          <li>
            The eye button (top right of the map) inspects features and shows debug and colour
            vision previews.
          </li>
        </ul>
        <button
          type="button"
          onClick={() => {
            onOpenChange(false);
            restartTour();
          }}
          className="text-primary self-start text-xs font-semibold hover:underline"
        >
          Show the tour again
        </button>
        <h3 className="pt-2 text-sm font-semibold">Keyboard shortcuts</h3>
        <dl className="divide-y text-sm">
          {SHORTCUTS.map(([keys, what]) => (
            <div key={keys} className="flex items-center justify-between gap-4 py-1.5">
              <dt>{what}</dt>
              <dd>
                <kbd className="bg-muted rounded border px-1.5 py-0.5 font-mono text-xs">
                  {keys}
                </kbd>
              </dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  );
}
