"use client";

import { Loader2, Wand2 } from "lucide-react";

import { Button } from "@wadzzo/ui/poster/button";
import { api } from "~/utils/api";
import { aiErrorToast } from "~/ui/ai/ai-errors";
import { AiCostNote, useAiCost } from "~/ui/ai/shared";

export const plainText = (html: string) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** "Enhance with AI" for a rich-text field (used by the create pages). */
export function EnhanceButton({
  text,
  onEnhanced,
}: {
  text: string;
  onEnhanced: (t: string) => void;
}) {
  const cost = useAiCost(["ai.enhance"]);
  const enhance = api.pinAgent.enhanceDescription.useMutation({
    onMutate: () => cost.start(),
    onSuccess: (d) => {
      onEnhanced(d.enhancedDescription);
      cost.done();
    },
    onError: (e) => {
      cost.reset();
      aiErrorToast(e, "Couldn't enhance it");
    },
  });
  return (
    <div className="flex items-center justify-end gap-1">
      {!enhance.isPending && <AiCostNote target={cost.target} done="Enhanced" />}
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={!plainText(text ?? "") || enhance.isPending}
        onClick={() => enhance.mutate({ description: text.trim() })}
      >
        {enhance.isPending ? <Loader2 className="animate-spin" /> : <Wand2 />} Enhance with AI
      </Button>
    </div>
  );
}
