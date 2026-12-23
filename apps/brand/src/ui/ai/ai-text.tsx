"use client";

import {
  ChevronDown,
  Loader2,
  Minimize2,
  PenLine,
  Briefcase,
  PartyPopper,
  Sparkles,
  Maximize2,
  Undo2,
} from "lucide-react";
import { useContext, useState } from "react";

import { Button } from "@wadzzo/ui/poster/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@wadzzo/ui/poster/dropdown-menu";
import { cn } from "@wadzzo/ui/lib/cn";
import type { FillForm } from "@wadzzo/schemas/ai-forms";
import { api } from "~/utils/api";

import { AiCostNote, AiQuota, htmlToText, useAiCost } from "./shared";
import { aiErrorToast } from "./ai-errors";
import { AiInBox } from "./in-box";

type Mode = "write" | "improve" | "shorter" | "longer" | "fun" | "professional";
const REWRITES: { mode: Mode; label: string; icon: typeof PenLine }[] = [
  { mode: "improve", label: "Improve writing", icon: Sparkles },
  { mode: "shorter", label: "Make shorter", icon: Minimize2 },
  { mode: "longer", label: "Make longer", icon: Maximize2 },
  { mode: "fun", label: "More fun", icon: PartyPopper },
  { mode: "professional", label: "More professional", icon: Briefcase },
];

/**
 * The AI button for one text field. Empty field → "Write with AI" (one click);
 * with text → a menu of rewrites. Uses the rest of the form as context, and
 * offers an undo after every change.
 */
export function AiTextButton({
  form,
  field,
  value,
  onChange,
  context,
  format = "text",
  maxChars,
  className,
}: {
  form: FillForm;
  /** Human name of the field, e.g. "title" or "description". */
  field: string;
  value: string;
  onChange: (text: string) => void;
  context?: Record<string, string>;
  format?: "text" | "html";
  maxChars?: number;
  className?: string;
}) {
  const [previous, setPrevious] = useState<string | null>(null);
  const cost = useAiCost(["ai.text"]);
  const write = api.ai.writeField.useMutation({
    onMutate: () => cost.start(),
    onError: (e) => {
      cost.reset();
      aiErrorToast(e);
    },
    onSuccess: ({ text }) => {
      onChange(text);
      cost.done();
    },
  });
  const empty = (format === "html" ? htmlToText(value) : value.trim()).length === 0;
  const inBox = useContext(AiInBox);

  const run = (mode: Mode) => {
    setPrevious(value);
    write.mutate({
      form,
      field,
      mode,
      current: value,
      format,
      maxChars,
      context: context ?? {},
    });
  };

  const undo = () => {
    if (previous === null) return;
    onChange(previous);
    setPrevious(null);
  };

  const menu = (
    <DropdownMenuContent align="end" className="w-60">
      {/* Two lines: what the menu does, then the day's AI use, never squeezed side by side. */}
      <DropdownMenuLabel className="grid justify-items-start gap-1.5 py-2 text-xs font-normal">
        <span className="text-foreground font-semibold">Rewrite the {field}</span>
        <AiQuota kind="text" className="max-w-full text-[10px]" />
      </DropdownMenuLabel>
      <DropdownMenuSeparator />
      {REWRITES.map((r) => (
        <DropdownMenuItem key={r.mode} onSelect={() => run(r.mode)}>
          <r.icon className="text-muted-foreground size-4" /> {r.label}
        </DropdownMenuItem>
      ))}
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={() => run("write")}>
        <PenLine className="text-muted-foreground size-4" /> Write a new one
      </DropdownMenuItem>
      {previous !== null && (
        <DropdownMenuItem onSelect={undo}>
          <Undo2 className="text-muted-foreground size-4" /> Undo the last change
        </DropdownMenuItem>
      )}
    </DropdownMenuContent>
  );

  // Inside the box: small, so it never covers the text (the box keeps room for it).
  if (inBox) {
    const pill =
      "bg-primary/10 text-primary hover:bg-primary/20 inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap transition-colors disabled:opacity-70";
    const round =
      "bg-primary/10 text-primary hover:bg-primary/20 inline-flex size-7 items-center justify-center rounded-full transition-colors disabled:opacity-70";
    const canUndo = previous !== null && !write.isPending;
    return (
      <div
        data-ai={empty || write.isPending ? "wide" : canUndo ? "two" : "one"}
        className={cn("flex items-center gap-1", className)}
      >
        <AiCostNote target={cost.target} done="Written with AI" toastOnly />
        {write.isPending ? (
          <span className={pill} role="status">
            <Loader2 className="size-3.5 animate-spin" /> Writing…
          </span>
        ) : empty ? (
          <button type="button" className={pill} onClick={() => run("write")}>
            <PenLine className="size-3.5" /> Write with AI
          </button>
        ) : (
          <>
            {canUndo && (
              <button
                type="button"
                className={round}
                onClick={undo}
                aria-label="Undo the AI change"
                title="Undo the AI change"
              >
                <Undo2 className="size-3.5" />
              </button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className={round}
                  aria-label={`Rewrite the ${field} with AI`}
                  title="Rewrite with AI"
                >
                  <Sparkles className="size-3.5" />
                </button>
              </DropdownMenuTrigger>
              {menu}
            </DropdownMenu>
          </>
        )}
      </div>
    );
  }

  return (
    <div className={cn("flex items-center gap-1", className)}>
      {previous !== null && !write.isPending && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs"
          onClick={() => {
            onChange(previous);
            setPrevious(null);
          }}
        >
          <Undo2 className="size-3.5" /> Undo
        </Button>
      )}
      {!write.isPending && <AiCostNote target={cost.target} done="Written with AI" />}
      {empty ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-7 gap-1.5 px-2.5 text-xs"
          disabled={write.isPending}
          onClick={() => run("write")}
        >
          {write.isPending ? (
            <Loader2 className="size-3.5 animate-spin" />
          ) : (
            <PenLine className="text-primary size-3.5" />
          )}
          Write with AI
        </Button>
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 gap-1.5 px-2.5 text-xs"
              disabled={write.isPending}
            >
              {write.isPending ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Sparkles className="text-primary size-3.5" />
              )}
              AI
              <ChevronDown className="size-3 opacity-60" />
            </Button>
          </DropdownMenuTrigger>
          {menu}
        </DropdownMenu>
      )}
    </div>
  );
}
/** Marks it for `Field`, which then puts it inside the text box. */
AiTextButton.inBox = true;
