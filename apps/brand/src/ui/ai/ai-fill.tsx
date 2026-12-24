"use client";

import { ChevronDown, Loader2, Sparkles, Undo2, Wand2 } from "lucide-react";
import { useState } from "react";

import { cn } from "@wadzzo/ui/lib/cn";
import { Button } from "@wadzzo/ui/poster/button";
import { Textarea } from "@wadzzo/ui/poster/textarea";
import type { FillForm, FillResult } from "@wadzzo/schemas/ai-forms";
import { api } from "~/utils/api";

import { useFormCard } from "../form-card";
import { localNow, AiCostNote, AiQuota, useAiCost } from "./shared";
import { aiErrorToast } from "./ai-errors";

/**
 * "Fill with AI" at the top of a create form: describe it in a sentence and
 * every field is filled in for review. `apply` writes the result into the form
 * and returns an undo function (so the brand can take it all back). In a map card it starts
 * folded to one row, so the form's own fields come first.
 */
export function AiFillCard<F extends FillForm>({
  form,
  context,
  apply,
  examples,
  placeholder = "Describe what you want in a sentence or two…",
}: {
  form: F;
  /** Current form values, so the AI can build on what's there. */
  context?: Record<string, string>;
  apply: (result: FillResult<F>) => (() => void) | void;
  examples?: string[];
  placeholder?: string;
}) {
  const card = useFormCard();
  const [prompt, setPrompt] = useState("");
  const [undo, setUndo] = useState<(() => void) | null>(null);
  const [open, setOpen] = useState(!card);
  const cost = useAiCost(["ai.fill"]);
  const fill = api.ai.fillForm.useMutation({
    onMutate: () => cost.start(),
    onSuccess: (result) => {
      const restore = apply(result as FillResult<F>) ?? null;
      setUndo(() => restore);
      cost.done();
    },
    onError: (e) => {
      cost.reset();
      aiErrorToast(e);
    },
  });

  const run = () => fill.mutate({ form, prompt, ...localNow(), context: context ?? {} });

  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-expanded={false}
        className="border-primary/30 from-primary/10 via-card to-card hover:border-primary/60 flex w-full items-center gap-2 rounded-xl border bg-linear-to-br p-2.5 text-left transition-colors"
      >
        <span className="bg-primary text-primary-foreground flex size-7 shrink-0 items-center justify-center rounded-lg">
          <Sparkles className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="font-hud block text-sm font-semibold">Fill with AI</span>
          <span className="text-muted-foreground block truncate text-xs">
            Describe it in a sentence and every field is filled in.
          </span>
        </span>
        <ChevronDown className="text-muted-foreground size-4 shrink-0" aria-hidden />
      </button>
    );

  return (
    <section
      className={cn(
        "border-primary/30 from-primary/10 via-card to-card relative overflow-hidden rounded-xl border bg-linear-to-br",
        // Tighter in a map card (~/ui/form-card).
        card ? "p-3" : "p-5",
      )}
    >
      <div className="mb-2.5 flex items-center gap-2">
        <span className="bg-primary text-primary-foreground flex size-7 shrink-0 items-center justify-center rounded-lg">
          <Sparkles className="size-4" />
        </span>
        <h2 className="font-hud min-w-0 flex-1 truncate text-base font-semibold whitespace-nowrap">
          Fill with AI
        </h2>
        {card && (
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Fold Fill with AI"
            aria-expanded
            className="text-muted-foreground hover:text-foreground -mr-1 shrink-0 rounded-md p-1"
          >
            <ChevronDown className="size-4 rotate-180" />
          </button>
        )}
      </div>
      {/* The button sits in the box, like the chat's send button. */}
      <div className="relative">
        <Textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && prompt.trim().length >= 3) {
              e.preventDefault();
              run();
            }
          }}
          rows={2}
          maxLength={2000}
          placeholder={placeholder}
          className="bg-card min-h-20 resize-none pb-11"
          aria-label="Describe what you want the AI to fill in"
        />
        <Button
          type="button"
          size="sm"
          onClick={run}
          disabled={fill.isPending || prompt.trim().length < 3}
          className="absolute right-2 bottom-2 h-8 rounded-full px-3"
        >
          {fill.isPending ? <Loader2 className="animate-spin" /> : <Wand2 />}
          {fill.isPending ? "Filling…" : "Fill form"}
        </Button>
      </div>
      {examples && !prompt && (
        <div className="-mx-1 mt-2 flex [scrollbar-width:none] gap-1.5 overflow-x-auto px-1 pb-0.5">
          {examples.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => setPrompt(ex)}
              title={ex}
              className="bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground max-w-56 shrink-0 truncate rounded-full border px-2.5 py-1 text-xs whitespace-nowrap transition-colors"
            >
              {ex}
            </button>
          ))}
        </div>
      )}
      <div className="mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <AiQuota kind="text" />
        <p className="text-muted-foreground min-w-48 flex-1 text-[11px] leading-snug">
          Nothing is published — you review every field first.
        </p>
        {!fill.isPending && (
          <AiCostNote
            target={cost.target}
            done="Filled in. Review everything before you publish."
          />
        )}
        {undo && !fill.isPending && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            onClick={() => {
              undo();
              setUndo(null);
            }}
          >
            <Undo2 /> Undo
          </Button>
        )}
      </div>
    </section>
  );
}
