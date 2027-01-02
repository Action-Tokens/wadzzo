"use client";

import { type ChangeEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Controller,
  FormProvider,
  type SubmitHandler,
  useForm,
  useFormContext,
} from "react-hook-form";
import { z } from "zod";
import toast from "react-hot-toast";
import {
  Loader,
  MapPin,
  ImageIcon,
  CheckCircle,
  Coins,
  Wand2,
  Calendar,
  Tag,
  Plus,
} from "lucide-react";
import { cn } from "@wadzzo/ui/lib/cn";
import { Input } from "@wadzzo/ui/poster/input";
import { Label } from "@wadzzo/ui/components/label";
import { Textarea } from "@wadzzo/ui/poster/textarea";
import { Button } from "@wadzzo/ui/poster/button";
import { useCreatorStorageAcc } from "~/lib/state/wallet/stellar-balances";
import { api } from "~/utils/api";
import { useFormCard } from "~/ui/form-card";
import { BADWORDS } from "@wadzzo/schemas/banned-word";
import { collectGameInput } from "@wadzzo/schemas/collect-game";
import { PinType } from "@wadzzo/db";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@wadzzo/ui/poster/select";
import { Card, CardContent, CardHeader, CardTitle } from "@wadzzo/ui/poster/card";
import { Badge } from "@wadzzo/ui/components/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@wadzzo/ui/poster/tabs";
import { Dropzone } from "~/ui/upload/dropzone";
import { AiImageButton } from "~/ui/ai/ai-image";
import { Switch } from "@wadzzo/ui/components/switch";
import { LocationAddressDisplay } from "~/components/map/address-display";
import { UNLIMITED_COLLECTIONS } from "@wadzzo/agent-contract";
import {
  dayAfter,
  isLandmark,
  landmarkEnd,
  pinKindChoices,
  pinTypeLabel,
} from "@wadzzo/schemas/pin-kind";
import { FIELD_ROW, Field } from "~/ui/form-page";
import { RadiusInput, RadiusUnit } from "./radius-input";
import { aiErrorToast } from "~/ui/ai/ai-errors";
import { AiCostNote, useAiCost } from "~/ui/ai/shared";

export { UNLIMITED_COLLECTIONS };
/** The collection limit as people read it ("Unlimited" for the platform's no-cap value). */
export const formatLimit = (limit?: number) =>
  limit === undefined || Number.isNaN(limit)
    ? "—"
    : limit >= UNLIMITED_COLLECTIONS
      ? "Unlimited"
      : limit;

// Define types for assets and pins
export type AssetType = {
  id: number;
  code: string;
  issuer: string;
  thumbnail: string;
};

export const PAGE_ASSET_NUM = -10;
/** Stands in for "no cap": an open-edition item can be minted as long as fans claim it. */
export const OPEN_EDITION = 1_000_000;
export const NO_ASSET = -99;

export const createPinFormSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  description: z.string().optional(),
  title: z
    .string()
    .min(3, "Title must be at least 3 characters long")
    .refine(
      (value) => {
        return !BADWORDS.some((word) => value.toLowerCase().includes(word.toLowerCase()));
      },
      {
        message: "Input contains banned words.",
      },
    ),
  image: z.url().optional(),
  startDate: z.date(),
  endDate: z
    .date()
    .min(new Date(new Date().setHours(0, 0, 0, 0)), "End date cannot be in the past"),
  url: z.url("Please enter a valid URL").optional(),
  autoCollect: z.boolean(),
  token: z.number().optional(),
  tokenAmount: z.number().nonnegative().optional(),
  pinNumber: z.number().nonnegative().min(1, "Number of pins must be at least 1"),
  radius: z.number().nonnegative("Radius cannot be negative").default(50), // Set default radius to 50
  /** Collections allowed per pin; UNLIMITED_COLLECTIONS = no cap. */
  pinCollectionLimit: z
    .number({ error: "Set a collection limit, or turn on Unlimited" })
    .min(1, "Collection limit must be greater than 0"),
  tier: z.string().optional(),
  multiPin: z.boolean().default(false),
  collectGame: collectGameInput,
  type: z.enum(PinType).default(PinType.OTHER),
  tags: z.array(z.string()).default([]),
  /** The map layer (docs/layers); null = a regular pin. */
  layerId: z.string().nullable().optional(),
});
export type CreatePinType = z.infer<typeof createPinFormSchema>;

export function CollectionInputs({
  setSelectedToken,
  setRemainingBalance,
  assetsQuery,

  selectedToken,
  remainingBalance,
  showRadius = true,
  tier,
}: {
  setSelectedToken: (asset: (AssetType & { bal: number }) | undefined) => void;
  setRemainingBalance: (balance: number) => void;
  assetsQuery: {
    data?: {
      pageAsset?: {
        code: string;
        creatorId: string;
        issuer: string;
        thumbnail: string | null;
      };
      shopAsset: AssetType[];
    };
  };

  selectedToken: (AssetType & { bal: number }) | undefined;
  remainingBalance: number;
  /**
   * Show the radius input. Turn it off where the page already has one beside
   * the map: two inputs registered to the same field only keep the last one's
   * element in sync, so the first stops reflecting edits.
   */
  showRadius?: boolean;
  /**
   * The tier picker (`<TiersOptions />`). Given, it sits beside the token picker and the
   * number of pins sits beside the collection limit (two compact rows). Left out, the
   * older layout is kept (the admin pages).
   */
  tier?: ReactNode;
}) {
  const {
    control,
    register,
    watch,
    setValue,
    formState: { errors },
  } = useFormContext<z.infer<typeof createPinFormSchema>>();
  const { getAssetBalance } = useCreatorStorageAcc();
  // Items are minted when a fan claims them, so what a pin can hand out is the stock plus what the item's limit still lets us mint.
  const items = api.fan.gift.items.useQuery(undefined, { retry: false });

  /** The token for an asset id with its balance, or null when it isn't one of the brand's. */
  const resolveToken = (assetId: number): (AssetType & { bal: number }) | null => {
    if (assetId === PAGE_ASSET_NUM) {
      const pageAsset = assetsQuery.data?.pageAsset;
      if (!pageAsset) return null;
      return {
        bal: getAssetBalance({ code: pageAsset.code, issuer: pageAsset.issuer }),
        code: pageAsset.code,
        issuer: pageAsset.issuer,
        id: PAGE_ASSET_NUM,
        thumbnail: pageAsset.thumbnail ?? "",
      };
    }
    const asset = assetsQuery.data?.shopAsset.find((a: AssetType) => a.id === assetId);
    if (!asset) return null;
    const item = items.data?.find((i) => i.id === asset.id);
    const bal = item
      ? item.mintable === null
        ? OPEN_EDITION
        : item.stock + item.mintable
      : getAssetBalance({ code: asset.code, issuer: asset.issuer });
    return { ...asset, bal };
  };

  // A token set from code (a template) picks up its balance once the brand's assets have
  // loaded; one the brand no longer has is cleared, so the pin can't promise it.
  const tokenValue = watch("token");
  const assetsLoaded = Boolean(assetsQuery.data);
  useEffect(() => {
    if (tokenValue === undefined) {
      if (selectedToken) {
        setSelectedToken(undefined);
        setRemainingBalance(0);
      }
      return;
    }
    if (selectedToken?.id === tokenValue || !assetsLoaded) return;
    const token = resolveToken(tokenValue);
    if (token) {
      setSelectedToken(token);
      setRemainingBalance(token.bal);
    } else {
      setValue("token", undefined);
      toast("The saved token isn't available any more — choose another", { id: "token-missing" });
    }
    // resolveToken reads the same queries listed here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tokenValue, assetsLoaded, items.data, selectedToken?.id]);

  const paired = tier !== undefined;
  const tokenField = (
    <Field label="Token">
      <div className="space-y-2">
        <Controller
          name="token"
          control={control}
          render={({ field }) => (
            <Select
              onValueChange={(value) => {
                const selectedAssetId = Number(value);
                field.onChange(selectedAssetId === NO_ASSET ? undefined : selectedAssetId);

                if (selectedAssetId === NO_ASSET) {
                  setSelectedToken(undefined);
                  setRemainingBalance(0);
                  return;
                }

                if (selectedAssetId === PAGE_ASSET_NUM) {
                  const pageAsset = assetsQuery.data?.pageAsset;
                  if (pageAsset) {
                    const bal = getAssetBalance({
                      code: pageAsset.code,
                      issuer: pageAsset.issuer,
                    });
                    setSelectedToken({
                      bal,
                      code: pageAsset.code,
                      issuer: pageAsset.issuer,
                      id: PAGE_ASSET_NUM,
                      thumbnail: pageAsset.thumbnail ?? "",
                    });
                    setRemainingBalance(bal);
                  } else {
                    toast.error("No page asset found");
                  }
                  return;
                }

                const selectedAsset = assetsQuery.data?.shopAsset.find(
                  (asset: AssetType) => asset.id === selectedAssetId,
                );
                if (selectedAsset) {
                  const item = items.data?.find((i) => i.id === selectedAsset.id);
                  const bal = item
                    ? item.mintable === null
                      ? OPEN_EDITION
                      : item.stock + item.mintable
                    : getAssetBalance({
                        code: selectedAsset.code,
                        issuer: selectedAsset.issuer,
                      });
                  setSelectedToken({ ...selectedAsset, bal: bal });
                  setRemainingBalance(bal);
                }
              }}
              value={(field.value ?? NO_ASSET).toString()}
            >
              <SelectTrigger className="bg-card border-border">
                <SelectValue placeholder="Choose Token" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_ASSET.toString()}>Pin (No asset)</SelectItem>
                {assetsQuery.data?.pageAsset && (
                  <SelectItem value={PAGE_ASSET_NUM.toString()}>
                    {assetsQuery.data.pageAsset.code} - Page Asset
                  </SelectItem>
                )}
                {assetsQuery.data?.shopAsset?.map((asset: AssetType) => (
                  <SelectItem key={asset.id} value={asset.id.toString()}>
                    {asset.code}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
      </div>
    </Field>
  );
  const radiusField = (
    <Field
      label={
        <>
          Radius (<RadiusUnit long />)
        </>
      }
      htmlFor="radius"
      error={errors.radius?.message}
    >
      <RadiusInput
        control={control}
        min={0}
        className="bg-card border-border focus:ring-ring"
        placeholder="50"
      />
    </Field>
  );
  const pinNumberField = (
    <Field label="Number of pins" htmlFor="pinNumber" required error={errors.pinNumber?.message}>
      <Input
        type="number"
        id="pinNumber"
        min={1}
        {...register("pinNumber", { valueAsNumber: true })}
        className="bg-card border-border focus:ring-ring"
        placeholder="1"
      />
    </Field>
  );
  // Unlimited is the platform's no-cap value. A token runs out, so a pin that gives one away
  // needs a real limit (an open-edition item is the exception: it never runs out).
  const limit = watch("pinCollectionLimit");
  const unlimited = limit >= UNLIMITED_COLLECTIONS;
  const tokenRunsOut = Boolean(selectedToken && selectedToken.bal < UNLIMITED_COLLECTIONS);
  const setLimit = (value: number) =>
    setValue("pinCollectionLimit", value, { shouldValidate: true, shouldDirty: true });
  // Only the label above the field, so it lines up with "Number of Pins" beside it; the
  // Unlimited switch sits under the field (a narrow map card has no room for both).
  const limitLabel = paired ? "Collection limit" : "Pin collection limit";
  const unlimitedSwitch = (
    <label className="text-muted-foreground flex w-fit cursor-pointer items-center gap-2 text-xs font-medium">
      <Switch
        checked={unlimited}
        disabled={tokenRunsOut && !unlimited}
        onCheckedChange={(on) =>
          // Off: an empty field to fill in (submitting it empty asks for a number).
          on
            ? setLimit(UNLIMITED_COLLECTIONS)
            : setValue("pinCollectionLimit", NaN, { shouldDirty: true })
        }
        aria-label="Unlimited collections"
      />
      Unlimited
    </label>
  );
  // A token picked while the limit is unlimited: bring the warning into view (in a map card
  // it's otherwise below the fold, and all the brand sees is a disabled Create button).
  const blockedByToken = Boolean(selectedToken && unlimited && tokenRunsOut);
  const warningRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (blockedByToken)
      warningRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [blockedByToken, selectedToken?.id]);
  const limitInput = (
    <Controller
      name="pinCollectionLimit"
      control={control}
      render={({ field }) => (
        <Input
          type="number"
          id="pinCollectionLimit"
          min={1}
          max={tokenRunsOut ? selectedToken?.bal : undefined}
          name={field.name}
          ref={field.ref}
          onBlur={field.onBlur}
          disabled={unlimited}
          value={unlimited || Number.isNaN(field.value) ? "" : field.value}
          onChange={(e) => field.onChange(e.target.value === "" ? NaN : Number(e.target.value))}
          className="bg-card border-border focus:ring-ring"
          placeholder={
            unlimited ? "Unlimited" : tokenRunsOut ? `Up to ${selectedToken?.bal}` : "e.g. 100"
          }
        />
      )}
    />
  );
  // Required unless Unlimited is on (then the box is off and needs nothing).
  const limitField = (
    <Field
      label={limitLabel}
      htmlFor="pinCollectionLimit"
      required={!unlimited}
      optional={false}
      error={errors.pinCollectionLimit?.message}
    >
      <div className="space-y-2">
        {limitInput}
        {unlimitedSwitch}
      </div>
    </Field>
  );
  const limitNotes = (
    <>
      {selectedToken && blockedByToken && (
        <div
          ref={warningRef}
          role="alert"
          className="border-warning/40 bg-warning/10 space-y-2 rounded-md border p-3 text-xs"
        >
          <p className="text-foreground">
            {selectedToken.bal > 0 ? (
              <>
                <strong>{selectedToken.code}</strong> has {selectedToken.bal} left to give, so this
                pin can&apos;t be unlimited. Set a limit of up to {selectedToken.bal}.
              </>
            ) : (
              <>
                <strong>{selectedToken.code}</strong> has none left to give, so this pin can&apos;t
                hand it out. Choose another token, or add more {selectedToken.code} first.
              </>
            )}
          </p>
          {selectedToken.bal > 0 && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-7 px-2.5 text-xs"
              onClick={() => setLimit(selectedToken.bal)}
            >
              Set limit to {selectedToken.bal}
            </Button>
          )}
        </div>
      )}
      {selectedToken && !blockedByToken && (
        <div className="bg-muted space-y-1 rounded p-2 text-xs">
          <div className="flex justify-between">
            <span className="text-muted-foreground">Available Balance:</span>
            <span className="font-medium">
              {selectedToken.bal === OPEN_EDITION
                ? "Open edition"
                : selectedToken.bal.toLocaleString()}
            </span>
          </div>
          {tokenRunsOut && !Number.isNaN(remainingBalance) && (
            <div className="flex justify-between">
              <span className="text-muted-foreground">Remaining Balance:</span>
              <span
                className={`font-medium ${remainingBalance < 0 ? "text-destructive" : "text-foreground"}`}
              >
                {remainingBalance}
              </span>
            </div>
          )}
        </div>
      )}
      {selectedToken && !unlimited && remainingBalance < 0 && (
        <p className="text-destructive text-sm">Insufficient token balance</p>
      )}
    </>
  );

  if (paired)
    return (
      <div className="space-y-4">
        <div className={cn(FIELD_ROW, "[&_[data-slot=select-trigger]]:w-full")}>
          {tier}
          {tokenField}
        </div>
        {showRadius && radiusField}
        <div className="space-y-2">
          <div className={FIELD_ROW}>
            {pinNumberField}
            {limitField}
          </div>
          {limitNotes}
        </div>
      </div>
    );

  return (
    <div className="space-y-4">
      {tokenField}
      <div className={showRadius ? FIELD_ROW : "grid grid-cols-1 gap-4"}>
        {showRadius && radiusField}
        {pinNumberField}
      </div>
      <div className="space-y-2">
        {limitField}
        {limitNotes}
      </div>
    </div>
  );
}
/** Pin cover image: a wide drag-and-drop area with preview, plus "Generate" with AI. */
export function ImageUploadField({
  value,
  onChange,
  ai,
}: {
  value?: string;
  onChange: (url: string | undefined) => void;
  ai?: { form: "pin" | "hotspot"; suggestedPrompt: string };
}) {
  return (
    <div className="space-y-2">
      <div className="flex min-h-7 items-center justify-between gap-2">
        <Label className="text-sm font-medium">Cover image</Label>
        {ai && (
          <AiImageButton
            form={ai.form}
            aspect="wide"
            className="h-7 px-2.5 text-xs"
            label="Generate"
            suggestedPrompt={ai.suggestedPrompt}
            onImage={(url) => onChange(url)}
          />
        )}
      </div>
      <Dropzone
        endpoint="imageUploader"
        shape="wide"
        value={value}
        onChange={(url) => onChange(url)}
        label="Drop the pin's cover image"
      />
    </div>
  );
}

type KindForm = { type?: PinType; startDate?: Date; endDate?: Date; multiPin?: boolean };

/**
 * Pin type (General / Event) and, on pin forms, the Landmark tick (docs/superpowers/specs/
 * 2026-12-07-pin-type-landmark-design.md). Ticked: the type is LANDMARK, the picker hides and the
 * end date is 100 years after the start (kept in step when the start changes). Unticked: General,
 * ending a day after the start. Hotspot forms show only the picker.
 */
export function PinKindField({ landmark }: { landmark: boolean }) {
  const { control, watch, setValue, getValues } = useFormContext<KindForm>();
  const type = watch("type");
  const start = watch("startDate");
  const ticked = landmark && isLandmark(type);

  useEffect(() => {
    if (!ticked || !(start instanceof Date) || Number.isNaN(start.getTime())) return;
    const end = landmarkEnd(start);
    if (getValues("endDate")?.getTime() !== end.getTime())
      setValue("endDate", end, { shouldDirty: true, shouldValidate: true });
  }, [ticked, start, getValues, setValue]);

  const setLandmark = (on: boolean) => {
    const from = getValues("startDate") ?? new Date();
    setValue("type", on ? PinType.LANDMARK : PinType.OTHER, { shouldDirty: true });
    setValue("endDate", on ? landmarkEnd(from) : dayAfter(from), {
      shouldDirty: true,
      shouldValidate: true,
    });
  };

  const choices = pinKindChoices(type);
  // A hotspot template saved as a landmark still shows what it is.
  if (!landmark && isLandmark(type)) choices.push(PinType.LANDMARK);

  return (
    <div className="space-y-3">
      {!ticked && (
        <Field label="Pin type" htmlFor="pin-type" optional={false}>
          <Controller
            name="type"
            control={control}
            render={({ field }) => (
              <Select value={field.value} onValueChange={field.onChange}>
                <SelectTrigger id="pin-type" className="w-full">
                  <SelectValue placeholder="Choose a type" />
                </SelectTrigger>
                <SelectContent>
                  {choices.map((t) => (
                    <SelectItem key={t} value={t}>
                      {pinTypeLabel(t)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        </Field>
      )}
      {landmark && (
        <label className="flex cursor-pointer items-center gap-3 rounded-lg border p-3">
          <span className="flex-1">
            <span className="block text-sm font-medium">Landmark</span>
            <span className="text-muted-foreground block text-xs">
              A permanent place. It never expires.
            </span>
          </span>
          <Switch checked={ticked} onCheckedChange={setLandmark} aria-label="Landmark" />
        </label>
      )}
    </div>
  );
}

/** Schedule's end date for a landmark: there isn't one. */
export function LandmarkEnds() {
  return (
    <Field label="Ends">
      <p className="bg-muted text-muted-foreground flex h-9 items-center rounded-md px-3 text-sm">
        No expiry date (Landmark)
      </p>
    </Field>
  );
}

/** The Multi pin switch, a plain row in Collect. */
export function MultiPinRow() {
  const { control } = useFormContext<KindForm>();
  return (
    <label className="flex cursor-pointer items-center gap-3 rounded-lg border p-4">
      <span className="flex-1">
        <span className="block text-sm font-medium">Multi pin</span>
        <span className="text-muted-foreground block text-xs">
          Allow fans to collect more than one pin here.
        </span>
      </span>
      <Controller
        name="multiPin"
        control={control}
        render={({ field }) => (
          <Switch checked={Boolean(field.value)} onCheckedChange={field.onChange} />
        )}
      />
    </label>
  );
}

export function TiersOptions({
  creatorId,
  shared = false,
}: {
  creatorId?: string;
  /** For several brands at once: only the choices every brand has (a paid tier is one brand's). */
  shared?: boolean;
} = {}) {
  const tiersQuery = api.fan.member.getAllMembership.useQuery({ creatorId }, { enabled: !shared });
  const { control } = useFormContext<CreatePinType>();
  if (tiersQuery.isLoading) return <div className="skeleton h-10 w-20"></div>;
  const tiers = shared ? [] : tiersQuery.data;
  if (tiers) {
    return (
      <Field label="Access">
        <Controller
          name="tier"
          control={control}
          render={({ field }) => (
            <Select
              value={field.value ?? ""}
              onValueChange={(value) => {
                field.onChange(value);
              }}
            >
              <SelectTrigger className="bg-card border-border">
                <SelectValue placeholder="Choose Tier" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="public">Public</SelectItem>
                <SelectItem value="private">Only Followers</SelectItem>
                {tiers.map((model) => (
                  <SelectItem key={model.id} value={model.id.toString()}>
                    {`${model.name} : ${model.price} ${model.creator.pageAsset?.code}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
      </Field>
      // <div>
      //     <h4 className="text-sm font-semibold text-foreground">Tier Settings</h4>
      //     <Controller
      //         name="tier"
      //         control={control}
      //         render={({ field }) => (
      //             <select {...field} className="select select-bordered ">
      //                 <option disabled>Choose Tier</option>
      //                 <option value="public">Public</option>
      //                 <option value="private">Only Followers</option>
      //                 {tiersQuery.data.map((model) => (
      //                     <option
      //                         key={model.id}
      //                         value={model.id}
      //                     >{`${model.name} : ${model.price} ${model.creator.pageAsset?.code}`}</option>
      //                 ))}
      //             </select>
      //         )}
      //     />
      // </div>
    );
  }
}

export function EnhanceDescriptionButton({ className }: { className?: string }) {
  const { watch, setValue } = useFormContext<z.infer<typeof createPinFormSchema>>();
  const description = watch("description");
  const [isLoading, setIsLoading] = useState(false);
  const enhanceCost = useAiCost(["ai.enhance"]);
  const enhanceDescriptionMutation = api.pinAgent.enhanceDescription.useMutation({
    onMutate: () => enhanceCost.start(),
    onSuccess: (data) => {
      setValue("description", data.enhancedDescription);
      enhanceCost.done();
    },
    onError: (err) => {
      enhanceCost.reset();
      aiErrorToast(err, "Failed to enhance description");
    },
  });

  const handleEnhance = async () => {
    if (!description || description.trim().length === 0) {
      toast.error("Please enter a description first");
      return;
    }

    setIsLoading(true);
    enhanceDescriptionMutation.mutate({
      description: description.trim(),
    });
    setIsLoading(false);
  };

  return (
    <>
      {/* An icon button inside the field: the cost shows in the toast only. */}
      <AiCostNote target={enhanceCost.target} done="Description enhanced" toastOnly />
      <Button
        type="button"

        size="sm"
        onClick={handleEnhance}
        disabled={
          !description || description.trim().length === 0 || enhanceDescriptionMutation.isPending
        }
        className={`${className} hover:bg-primary/10 h-6 w-6 gap-1 rounded-full px-2 text-xs`}
      >
        {enhanceDescriptionMutation.isPending ? (
          <>
            <Loader className="h-3 w-3 animate-spin" />
          </>
        ) : (
          <>
            <Wand2 className="h-3 w-3" />
          </>
        )}
      </Button>
    </>
  );
}
export function TagsSection({ suggestions }: { suggestions?: string[] } = {}) {
  const card = useFormCard();
  const { watch, getValues } = useFormContext<CreatePinType>();
  const title = watch("title");
  const description = watch("description");
  const type = watch("type");

  // The form holds the selection, so a template or AI fill that sets "tags" shows here.
  const { setValue } = useFormContext<CreatePinType>();
  const selectedTagIds = watch("tags") ?? [];
  const setSelectedTagIds = (next: string[] | ((prev: string[]) => string[])) => {
    const prev = getValues("tags") ?? [];
    setValue("tags", typeof next === "function" ? next(prev) : next);
  };
  const [newTagInput, setNewTagInput] = useState("");
  const [aiTags, setAiTags] = useState<string[]>([]); // AI suggested labels
  // "Fill with AI" hands its tag ideas in here as one-click suggestions.
  // (adjusted during render when a new set of suggestions arrives)
  const [seenSuggestions, setSeenSuggestions] = useState(suggestions);
  if (seenSuggestions !== suggestions) {
    setSeenSuggestions(suggestions);
    if (suggestions?.length) setAiTags(suggestions);
  }

  const myTagsQuery = api.tag.myTags.useQuery({});

  const createTagM = api.tag.create.useMutation({
    onSuccess: () => {
      void myTagsQuery.refetch();
    },
    onError: (err) => toast.error(err.message),
  });

  const tagCost = useAiCost(["tags.generate"]);
  const aiGenerateM = api.tag.aiGenerate.useMutation({
    onMutate: () => tagCost.start(),
    onSuccess: (data) => {
      setAiTags(data.tags);
      tagCost.done();
    },
    onError: (err) => {
      tagCost.reset();
      aiErrorToast(err);
    },
  });

  const handleCreateTag = () => {
    const label = newTagInput.trim();
    if (!label) return;
    createTagM.mutate(
      { label },
      {
        onSuccess: (tag) => {
          setSelectedTagIds((prev) => [...prev, tag.id]);
          setNewTagInput("");
        },
      },
    );
  };

  const handleAiGenerate = () => {
    const latitude = getValues("lat");
    const longitude = getValues("lng");
    // The tags are found from where the pin is, so it needs a place first.
    if (typeof latitude !== "number" || typeof longitude !== "number")
      return void toast.error("Place the pin on the map first, then try AI Tags");
    aiGenerateM.mutate({
      title: title ?? "",
      description: description ?? "",
      type: type ?? "OTHER",
      latitude,
      longitude,
    });
  };

  const handleAddAiTag = (label: string) => {
    createTagM.mutate(
      { label },
      {
        onSuccess: (tag) => {
          setSelectedTagIds((prev) => (prev.includes(tag.id) ? prev : [...prev, tag.id]));
          setAiTags((prev) => prev.filter((t) => t !== label));
        },
      },
    );
  };

  const toggleTag = (id: string) => {
    setSelectedTagIds((prev) => (prev.includes(id) ? prev.filter((t) => t !== id) : [...prev, id]));
  };

  const content = (
    <>
      {/* Action buttons (wrapping in a narrow map card) */}
      <div className="flex flex-wrap gap-2">
        <div
          className={cn("flex flex-1 items-center gap-2", card ? "basis-full" : "min-w-[220px]")}
        >
          <Input
            placeholder="New tag name..."
            value={newTagInput}
            onChange={(e) => setNewTagInput(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), handleCreateTag())}
            className="bg-card border-border"
          />
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleCreateTag}
            disabled={!newTagInput.trim() || createTagM.isPending}
          >
            {createTagM.isPending ? (
              <Loader className="h-3 w-3 animate-spin" />
            ) : (
              <Plus className="h-4 w-4" />
            )}
            New Tag
          </Button>
        </div>

        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={handleAiGenerate}
          disabled={!title || aiGenerateM.isPending}
          className="border-primary/40 text-primary hover:bg-primary/10"
        >
          {aiGenerateM.isPending ? (
            <Loader className="mr-1 h-3 w-3 animate-spin" />
          ) : (
            <Wand2 className="mr-1 h-3 w-3" />
          )}
          AI Tags
        </Button>
        {!aiGenerateM.isPending && <AiCostNote target={tagCost.target} done="Tags suggested" />}
      </div>

      {/* AI suggested tags */}
      {aiTags.length > 0 && (
        <div className="space-y-2">
          <p className="text-muted-foreground text-xs font-medium">
            AI Suggestions — click to add:
          </p>
          <div className="flex flex-wrap gap-2">
            {aiTags.map((label) => (
              <button
                key={label}
                type="button"
                onClick={() => handleAddAiTag(label)}
                className="border-primary/50 text-primary hover:bg-primary/10 flex items-center gap-1 rounded-full border border-dashed px-2 py-1 text-xs transition-colors"
              >
                <Plus className="h-3 w-3" />
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Creator's existing tags */}
      {myTagsQuery.isLoading && <p className="text-muted-foreground text-xs">Loading tags...</p>}
      {myTagsQuery.data && myTagsQuery.data.length > 0 && (
        <div className="space-y-2">
          <p className="text-muted-foreground text-xs font-medium">Your tags:</p>
          <div className="flex flex-wrap gap-2">
            {myTagsQuery.data.map((tag) => {
              const selected = selectedTagIds.includes(tag.id);
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => toggleTag(tag.id)}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                    selected
                      ? "bg-primary text-primary-foreground border-primary"
                      : "bg-muted text-muted-foreground border-border hover:border-primary/50"
                  }`}
                >
                  {selected && <span className="mr-1">✓</span>}
                  {tag.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {selectedTagIds.length > 0 && (
        <p className="text-muted-foreground text-xs">{selectedTagIds.length} tag(s) selected</p>
      )}
    </>
  );
  // A field of the Details section (the section around it is the box).
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">Tags</p>
      <div className="space-y-3">{content}</div>
    </div>
  );
}
