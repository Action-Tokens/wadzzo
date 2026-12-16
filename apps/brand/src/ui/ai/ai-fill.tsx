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
      <div className="mb-3 flex items-center gap-2">
        <span className="bg-primary text-primary-foreground flex size-7 items-center justify-center rounded-lg">
          <Sparkles className="size-4" />
        </span>
        <h2 className="font-hud text-base font-semibold">Fill with AI</h2>
        <AiQuota kind="text" className="ml-auto" />
        {card && (
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Fold Fill with AI"
            aria-expanded
            className="text-muted-foreground hover:text-foreground -mr-1 rounded-md p-1"
          >
            <ChevronDown className="size-4 rotate-180" />
          </button>
        )}
      </div>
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
        className="bg-card resize-none"
        aria-label="Describe what you want the AI to fill in"
      />
      {examples && !prompt && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {examples.map((ex) => (
            <button
              key={ex}
              type="button"
              onClick={() => setPrompt(ex)}
              className="bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground rounded-full border px-2.5 py-1 text-xs transition-colors"
            >
              {ex}
            </button>
          ))}
        </div>
      )}
      <div className="mt-3 flex items-center gap-2">
        <p className="text-muted-foreground hidden text-xs sm:block">
          Nothing is published — you review every field first.
        </p>
        <div className="ml-auto flex items-center gap-2">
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
              onClick={() => {
                undo();
                setUndo(null);
              }}
            >
              <Undo2 /> Undo
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            onClick={run}
            disabled={fill.isPending || prompt.trim().length < 3}
          >
            {fill.isPending ? <Loader2 className="animate-spin" /> : <Wand2 />}
            {fill.isPending ? "Filling…" : "Fill form"}
          </Button>
        </div>
      </div>
    </section>
  );
}
