"use client";

import { KeyRound } from "lucide-react";
import Link from "next/link";
import toast from "react-hot-toast";

/** Where a person adds their own OpenAI or Gemini key. */
export const ADD_AI_KEY_HREF = "/ai?tab=keys";

/** The free daily allowance is used up (and there's no working key of their own). */
export const isAiLimit = (e: unknown) =>
  (e as { data?: { appCode?: string | null } } | null)?.data?.appCode === "AI_LIMIT_REACHED";

/**
 * An AI call's error as a toast. When the free allowance is used up, the toast says so with an
 * "Add API key" button, instead of a plain error.
 */
export function aiErrorToast(e: unknown, fallback = "The AI couldn't finish that. Try again.") {
  const message = e instanceof Error && e.message ? e.message : fallback;
  if (!isAiLimit(e)) {
    toast.error(message);
    return;
  }
  toast(
    (t) => (
      <div className="flex max-w-sm flex-col gap-2 text-sm">
        <p>{message}</p>
        <Link
          href={ADD_AI_KEY_HREF}
          onClick={() => toast.dismiss(t.id)}
          className="bg-foreground text-background inline-flex items-center gap-1.5 self-start rounded-md px-2.5 py-1 text-xs font-semibold"
        >
          <KeyRound className="size-3.5" /> Add API key
        </Link>
      </div>
    ),
    { id: "ai-limit", duration: 10_000 },
  );
}
