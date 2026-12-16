"use client";

import { Check, ImagePlus, Loader2, RefreshCw, Sparkles } from "lucide-react";
import { useState } from "react";

import { Button } from "@wadzzo/ui/poster/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@wadzzo/ui/poster/dialog";
import { Textarea } from "@wadzzo/ui/poster/textarea";
import { cn } from "@wadzzo/ui/lib/cn";
import type { FillForm } from "@wadzzo/schemas/ai-forms";
import { api } from "~/utils/api";

import { AiCostNote, AiQuota, useAiCost } from "./shared";
import { aiErrorToast } from "./ai-errors";

const ASPECT_CLASS = {
  square: "aspect-square",
  wide: "aspect-[3/2]",
  portrait: "aspect-[2/3]",
} as const;

/**
 * "Generate with AI" for an image field: a prompt (pre-written from the form),
 * a preview, then "Use this image". Nothing changes until the brand picks it.
 */
export function AiImageButton({
  form,
  suggestedPrompt,
  aspect = "wide",
  destination = "s3",
  onImage,
  label = "Generate with AI",
  className,
}: {
  form: FillForm;
  /** A starting prompt built from the form (title/description or the AI fill's brief). */
  suggestedPrompt: string;
  aspect?: "square" | "wide" | "portrait";
  /** Asset thumbnails go to IPFS; everything else to S3. */
  destination?: "s3" | "ipfs";
  onImage: (url: string, ipfsHash?: string) => void;
  label?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [prompt, setPrompt] = useState(suggestedPrompt);
  // Once the brand types its own description, reopening keeps it instead of the form's brief.
  const [edited, setEdited] = useState(false);
  const [result, setResult] = useState<{
    url: string;
    ipfsHash: string | null;
  } | null>(null);
  const utils = api.useUtils();
  const cost = useAiCost(["ai.image"]);
  const generate = api.ai.generateImage.useMutation({
    onMutate: () => cost.start(),
    onSuccess: (r) => {
      setResult(r);
      cost.done();
      void utils.ai.usage.invalidate();
    },
    onError: (e) => {
      cost.reset();
      aiErrorToast(e);
    },
  });

  // Each time it opens, start from the latest form content (unless an image is already
  // showing or the brand wrote its own description).
  const openDialog = () => {
    if (!result && !edited && suggestedPrompt) setPrompt(suggestedPrompt);
    setOpen(true);
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className={cn("gap-1.5", className)}
        onClick={openDialog}
      >
        <Sparkles className="text-primary size-4" /> {label}
      </Button>
      <Dialog open={open} onOpenChange={(o) => !generate.isPending && setOpen(o)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="font-hud flex items-center gap-2">
              <ImagePlus className="text-primary size-5" /> Generate an image
            </DialogTitle>
            <DialogDescription>
              Describe it, or keep the brief written from your form.
            </DialogDescription>
          </DialogHeader>

          <div
            className={cn(
              "bg-surface-2 relative w-full overflow-hidden rounded-lg border",
              ASPECT_CLASS[aspect],
              aspect === "portrait" && "mx-auto max-w-56",
            )}
          >
            {result ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={result.url} alt="Generated" className="size-full object-cover" />
            ) : (
              <div className="text-muted-foreground flex size-full flex-col items-center justify-center gap-2 text-sm">
                {generate.isPending ? (
                  <>
                    <Loader2 className="text-primary size-6 animate-spin" />
                    Creating your image — this takes up to a minute…
                  </>
                ) : (
                  <>
                    <ImagePlus className="text-faint size-8" />
                    Your image appears here
                  </>
                )}
              </div>
            )}
          </div>

          <Textarea
            value={prompt}
            onChange={(e) => {
              setPrompt(e.target.value);
              setEdited(true);
            }}
            rows={3}
            maxLength={1500}
            className="resize-none"
            aria-label="Image description"
          />

          <DialogFooter className="items-center gap-2 sm:justify-between">
            <AiQuota kind="image" />
            <div className="flex items-center gap-2">
              {!generate.isPending && <AiCostNote target={cost.target} done="Image generated" />}
              <Button
                type="button"
                variant={result ? "outline" : "default"}
                disabled={generate.isPending || prompt.trim().length < 3}
                onClick={() => generate.mutate({ form, prompt, aspect, destination })}
              >
                {generate.isPending ? (
                  <Loader2 className="animate-spin" />
                ) : result ? (
                  <RefreshCw />
                ) : (
                  <Sparkles />
                )}
                {generate.isPending ? "Generating…" : result ? "Try again" : "Generate"}
              </Button>
              {result && (
                <Button
                  type="button"
                  disabled={generate.isPending}
                  onClick={() => {
                    onImage(result.url, result.ipfsHash ?? undefined);
                    setOpen(false);
                    setResult(null);
                    setEdited(false);
                  }}
                >
                  <Check /> Use this image
                </Button>
              )}
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
