import { Loader2 } from "lucide-react";

import { DIG_STROKES } from "@wadzzo/ar-core/ar/dig";
import { cn } from "@wadzzo/ui/lib/cn";

/**
 * Under the shovel standing in the camera view (docs/hunts): what to do with it, and a dot for each
 * stroke. The digging itself is a thumb sliding anywhere on the view; holding it still digs too, and so
 * does tapping this, which is also what a keyboard or a screen reader does.
 */
export function DigControl({
  title,
  strokes,
  busy,
  onTap,
}: {
  title: string;
  strokes: number;
  /** Out of the ground, waiting for the server. */
  busy: boolean;
  onTap: () => void;
}) {
  // They have the hang of it: only the dots, so the hole isn't covered.
  const digging = strokes > 0 && !busy;
  return (
    <button
      type="button"
      disabled={busy}
      onClick={onTap}
      aria-label={
        busy ? `Collecting ${title}` : `Dig up ${title}: ${strokes} of ${DIG_STROKES} strokes`
      }
      aria-busy={busy}
      className={cn(
        "mx-auto flex touch-none bg-[#0b130e]/85 shadow-lg flex-col items-center justify-center gap-2 rounded-full focus-visible:ring-4 focus-visible:ring-white focus-visible:outline-hidden",
        digging ? "min-h-7 px-4" : "min-h-14 px-6",
      )}
    >
      {!digging && (
        <span className="flex items-center gap-2 text-[15px] font-bold whitespace-nowrap text-white">
          {busy && <Loader2 aria-hidden className="size-4 animate-spin" />}
          {busy ? "Out it comes…" : "Drag up and down to dig"}
        </span>
      )}
      <span aria-hidden className="flex gap-1.5">
        {Array.from({ length: DIG_STROKES }, (_, i) => (
          <span
            key={i}
            className={cn(
              "h-1.5 w-6 rounded-full transition-colors",
              i < strokes ? "bg-[#ffb629]" : "bg-white/25",
            )}
          />
        ))}
      </span>
    </button>
  );
}
