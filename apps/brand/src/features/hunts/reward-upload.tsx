"use client";

import { keepPreviousData } from "@tanstack/react-query";
import { Loader2, Upload } from "lucide-react";
import { useDeferredValue, useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";

import { MediaType } from "@wadzzo/db";
import { cn } from "@wadzzo/ui/lib/cn";
import { Button } from "@wadzzo/ui/poster/button";
import { Input } from "@wadzzo/ui/poster/input";
import { ipfsHashToPinataGatewayUrl } from "@wadzzo/utils/ipfs";

import { MAX_THUMB, MEDIA_KINDS } from "~/features/stores/media-kinds";
import { useCreateItem } from "~/features/stores/use-create-item";
import { Field } from "~/ui/form-page";
import { Dropzone } from "~/ui/upload/dropzone";
import { uploadToIpfs } from "~/ui/upload/ipfs";
import { api } from "~/utils/api";

import { useHuntBrand } from "./hunt-brand";

import { rewardItemCode, rewardItemInput } from "./reward-item";

type Errors = Partial<Record<"file" | "thumb" | "name" | "code", string>>;

const STEP_LABEL = {
  idle: "Create reward item",
  creating: "Creating…",
  signing: "Sign in your wallet…",
  confirming: "Confirming…",
} as const;

/**
 * "Upload new" in the hunt's reward step: an image, video, audio or 3D file becomes a new store
 * item, not for sale (only finishing the hunt gives it), and is picked as the reward.
 */
export function RewardUpload({
  huntTitle,
  onCreated,
  onBusyChange,
}: {
  huntTitle: string;
  onCreated: (assetId: number, limit: number) => void;
  /** True from "Create reward item" until the item is made (or not): the maker holds still. */
  onBusyChange?: (busy: boolean) => void;
}) {
  // Gone (the hunt was closed) by the time the item is made: it stays in the store, unpicked.
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );
  const [kind, setKind] = useState<MediaType>(MediaType.IMAGE);
  const [file, setFile] = useState("");
  const [thumb, setThumb] = useState("");
  const [name, setName] = useState(() => `${huntTitle.trim() || "Hunt"} reward`.slice(0, 60));
  const [code, setCode] = useState<string | null>(null); // null: follows the name
  const [limit, setLimit] = useState(100);
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const { create, step: walletStep } = useCreateItem();
  // An admin acting for a brand: the brand's item, made on the server with the platform paying.
  const brand = useHuntBrand();
  const forBrand = api.maps.hunt.createRewardItem.useMutation({
    onError: (e) => toast.error(e.message),
  });
  const step = forBrand.isPending ? "creating" : walletStep;
  const utils = api.useUtils();

  const k = MEDIA_KINDS.find((m) => m.type === kind) ?? MEDIA_KINDS[0]!;
  const shownCode = code ?? rewardItemCode(name);
  const codeOk = /^[A-Za-z]{4,12}$/.test(shownCode);
  const quoteInput = useDeferredValue({ code: shownCode, mintNow: 0, limit });
  const quote = api.fan.item.quote.useQuery(quoteInput, {
    // The signed-in brand's own wallet and items: not the acting brand's.
    enabled: codeOk && !brand,
    placeholderData: keepPreviousData,
  });
  const q = quote.data;
  const codeProblem = q?.problems.find((p) => p.includes("code"));
  const otherProblem = q?.problems.find((p) => !p.includes("code"));
  const busy = step !== "idle";
  useEffect(() => onBusyChange?.(busy), [busy, onBusyChange]);

  const submit = async () => {
    const e: Errors = {};
    if (!file) e.file = `Upload the ${k.label.toLowerCase()} file`;
    if (!thumb) e.thumb = "Upload a thumbnail";
    if (!name.trim()) e.name = "Give it a name";
    if (!codeOk) e.code = "4 to 12 letters, A to Z";
    else if (codeProblem) e.code = codeProblem;
    setErrors(e);
    if (Object.keys(e).length) return;
    if (otherProblem) return void toast.error(otherProblem);
    const item = rewardItemInput(
      { name, code: shownCode, mediaType: kind, mediaUrl: file, thumbnail: thumb },
      limit,
    );
    const id = brand
      ? await forBrand
          .mutateAsync({ creatorId: brand.id, item })
          .then((r) => r.assetId)
          .catch(() => null)
      : await create(item);
    if (id == null) return;
    void utils.fan.asset.myAssets.invalidate();
    void utils.maps.hunt.rewardItems.invalidate();
    toast.success("Reward item created");
    if (mounted.current) onCreated(id, limit);
  };

  return (
    <div className="space-y-4">
      <div
        role="radiogroup"
        aria-label="Kind of file"
        className="bg-muted grid grid-cols-4 gap-1 rounded-lg p-1"
      >
        {MEDIA_KINDS.map((m) => (
          <button
            key={m.type}
            type="button"
            role="radio"
            aria-checked={kind === m.type}
            disabled={busy}
            onClick={() => {
              setKind(m.type);
              setFile("");
            }}
            className={cn(
              "flex h-8 items-center justify-center gap-1 rounded-md text-xs font-medium transition-colors",
              kind === m.type
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <m.icon className="size-3.5" /> {m.label}
          </button>
        ))}
      </div>
      <Field label={`${k.label} file`} required error={errors.file}>
        <Dropzone
          key={k.type}
          endpoint={k.endpoint}
          shape="wide"
          value={file || null}
          description={k.hint}
          disabled={busy}
          onUploadingChange={setUploading}
          onChange={(url) => setFile(url ?? "")}
        />
      </Field>
      <Field
        label="Thumbnail"
        required
        error={errors.thumb}
        hint="The item's picture in wallets. PNG or JPG, under 1 MB."
      >
        <Dropzone
          endpoint="imageUploader"
          shape="square"
          className="max-w-40"
          accept="image/png,image/jpeg"
          description="PNG or JPG · max 1 MB"
          value={thumb || null}
          disabled={busy}
          onBeforeUpload={(f) => {
            if (f.size > MAX_THUMB) {
              toast.error("The thumbnail must be under 1 MB");
              return undefined;
            }
            return f;
          }}
          uploader={async (f) => ipfsHashToPinataGatewayUrl(await uploadToIpfs(f))}
          onUploadingChange={setUploading}
          onChange={(url) => setThumb(url ?? "")}
        />
      </Field>
      <Field label="Name" htmlFor="reward-name" required error={errors.name}>
        <Input
          id="reward-name"
          value={name}
          maxLength={60}
          disabled={busy}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <Field
        label="Short code"
        htmlFor="reward-code"
        required
        error={errors.code ?? (codeOk ? codeProblem : undefined)}
        hint="4 to 12 letters. Shown in fans' wallets."
      >
        <Input
          id="reward-code"
          value={shownCode}
          maxLength={12}
          disabled={busy}
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))}
        />
      </Field>
      <Field label="How many fans can claim it" htmlFor="reward-new-limit" required>
        <Input
          id="reward-new-limit"
          type="number"
          min={1}
          max={100_000}
          disabled={busy}
          value={limit}
          onChange={(e) =>
            setLimit(Math.min(100_000, Math.max(1, Math.floor(Number(e.target.value)) || 1)))
          }
        />
      </Field>
      {q && q.totalXlm > 0 && (
        <p className="text-muted-foreground text-xs">
          Creating it costs {q.totalXlm} XLM, once:{" "}
          {q.lines.map((l) => l.label.toLowerCase()).join(" and ")}. Your wallet asks you to sign.
        </p>
      )}
      {brand && (
        <p className="text-muted-foreground text-xs">
          Made for {brand.name}, in its store. The platform pays the cost.
        </p>
      )}
      {otherProblem && <p className="text-destructive text-xs">{otherProblem}</p>}
      <Button
        type="button"
        className="w-full"
        disabled={busy || uploading}
        onClick={() => void submit()}
      >
        {busy ? <Loader2 className="animate-spin" /> : <Upload />} {STEP_LABEL[step]}
      </Button>
    </div>
  );
}
