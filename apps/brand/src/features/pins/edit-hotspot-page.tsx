"use client";

import { CollectGameField } from "~/components/pins/collect-game-field";
import { collectGameSchema } from "@wadzzo/schemas/collect-game";
import { zodResolver } from "@hookform/resolvers/zod";
import { PinType } from "@wadzzo/db";
import { CalendarClock, Hexagon, Loader2, Repeat, Tag } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { FormProvider, useForm } from "react-hook-form";
import toast from "react-hot-toast";
import type { z } from "zod";

import type { StoredFeature } from "@wadzzo/geo/map-geometry";
import {
  ImageUploadField,
  MultiPinRow,
  PinKindField,
  UNLIMITED_COLLECTIONS,
} from "~/components/pins/pin-form-parts";
import { Button } from "@wadzzo/ui/poster/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@wadzzo/ui/poster/select";
import { Input } from "@wadzzo/ui/poster/input";
import { Label } from "@wadzzo/ui/components/label";
import { Switch } from "@wadzzo/ui/components/switch";
import { Textarea } from "@wadzzo/ui/poster/textarea";
import { cn } from "@wadzzo/ui/lib/cn";
import { updateHotspotFormSchema } from "@wadzzo/schemas/hotspot";
import { EmptyState } from "@wadzzo/ui/poster/empty-state";
import { ErrorState } from "@wadzzo/ui/poster/error-state";
import { useFormCard } from "~/ui/form-card";
import { Field, FormPage, FormSection } from "~/ui/form-page";
import { CenteredSpinner } from "@wadzzo/ui/patterns/spinner";
import { api, type RouterOutputs } from "~/utils/api";

import { AreaPreview, AreaSize, DROP_EVERY, LIFETIME, toInput } from "./hotspot-parts";
import { toastFormErrors } from "~/utils/form-errors";

import { LayerField } from "./layers/layer-field";
import { PinLookSection, toLookValue, type PinLookValue } from "./look/pin-look-section";
import { EDIT_HOTSPOT_STEP_FIELDS, type StepId } from "./step-fields";

type UpdateForm = z.infer<typeof updateHotspotFormSchema>;

/** The form's tabs in a map card (~/ui/form-card). */
const CARD_TABS = [
  { id: "details", label: "Details" },
  { id: "look", label: "Look" },
  { id: "collect", label: "Collect" },
  { id: "schedule", label: "Schedule" },
];
type Hotspot = NonNullable<RouterOutputs["maps"]["pin"]["hotspotForEdit"]>;

/** The map and list this page goes back to: the admin ones when it is opened in Admin. */
function useHotspotHome() {
  return (usePathname() ?? "").startsWith("/admin/")
    ? { map: "/admin/maps", manage: "/admin/pins/manage?type=hotspot" }
    : { map: "/pins", manage: "/pins/manage?type=hotspot" };
}

/** Edit a hotspot, on its own page or in a floating card on the base map (~/ui/form-card). */
export default function EditHotspotPage({ hotspotId }: { hotspotId: string }) {
  const { manage } = useHotspotHome();
  const hotspotQuery = api.maps.pin.hotspotForEdit.useQuery(hotspotId);
  const card = useFormCard();

  if (hotspotQuery.isLoading)
    return card ? (
      <div className="bg-card text-muted-foreground flex w-full items-center gap-2 rounded-[1.2rem] border-2 p-4 text-sm shadow-lg lg:w-[380px]">
        <Loader2 className="size-4 animate-spin" /> Opening hotspot…
      </div>
    ) : (
      <CenteredSpinner />
    );

  if (card && (hotspotQuery.isError || !hotspotQuery.data))
    return (
      <div className="bg-card flex w-full items-center gap-2 rounded-[1.2rem] border-2 p-4 text-sm shadow-lg lg:w-[380px]">
        <span className="flex-1">
          {hotspotQuery.error?.message ?? "That hotspot couldn't be opened."}
        </span>
        <Button size="sm" variant="ghost" onClick={card.onClose}>
          Close
        </Button>
      </div>
    );

  if (hotspotQuery.isError) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 pt-10 sm:px-6">
        <ErrorState
          message={hotspotQuery.error.message || "Failed to load hotspot"}
          onRetry={() => void hotspotQuery.refetch()}
        />
      </div>
    );
  }

  const hotspot = hotspotQuery.data;
  if (!hotspot) {
    return (
      <div className="mx-auto w-full max-w-3xl px-4 pt-10 sm:px-6">
        <EmptyState
          icon={Hexagon}
          title="Hotspot not found"
          description="This hotspot may have been removed or you may not have permission to edit it."
          action={
            <Button asChild>
              <Link href={manage}>Back to hotspots</Link>
            </Button>
          }
        />
      </div>
    );
  }

  return <EditHotspotForm hotspot={hotspot} />;
}

function EditHotspotForm({ hotspot: h }: { hotspot: Hotspot }) {
  const router = useRouter();
  const card = useFormCard();
  const utils = api.useUtils();
  const { manage, map } = useHotspotHome();

  const template = h.template;
  const [look, setLook] = useState<PinLookValue>(() => toLookValue(h.look));
  const [lookChanged, setLookChanged] = useState(false);

  const defaultValues: UpdateForm = {
    title: template?.title ?? "Untitled hotspot",
    description: template?.description ?? "",
    image: template?.image ?? "",
    url: template?.link ?? "",
    type: template?.type ?? PinType.OTHER,
    // Older hotspots stored "no limit" as 0.
    limit: template?.limit || UNLIMITED_COLLECTIONS,
    autoCollect: h.autoCollect ?? false,
    multiPin: h.multiPin ?? false,
    collectGame: collectGameSchema.nullable().catch(null).parse(h.collectGame),
    dropEveryDays: h.dropEveryDays,
    pinDurationDays: h.pinDurationDays,
    hotspotStartDate: new Date(h.hotspotStartDate),
    hotspotEndDate: new Date(h.hotspotEndDate),
    scope: "future_drops",
    layerId: h.layerId,
  };

  const methods = useForm<z.input<typeof updateHotspotFormSchema>, unknown, UpdateForm>({
    resolver: zodResolver(updateHotspotFormSchema),
    defaultValues,
  });

  const { register, handleSubmit, setValue, watch, setError, formState } = methods;
  const { errors, isDirty } = formState;
  const values = watch();
  const unlimited = values.limit >= UNLIMITED_COLLECTIONS;

  const update = api.maps.pin.updateHotspot.useMutation({
    onSuccess: () => {
      toast.success("Hotspot updated");
      void utils.maps.pin.hotspotForEdit.invalidate(h.id);
      void utils.maps.pin.getHotspot.invalidate({ hotspotId: h.id });
      void utils.maps.pin.myHotspots.invalidate();
      void utils.maps.pin.getMyPins.invalidate();
      void utils.maps.pin.getCreatorPins.invalidate();
      void utils.maps.pin.getCreatorHotspots.invalidate();
      void utils.maps.layer.list.invalidate();
      if (card) card.onDone();
      else router.push(`${map}?hotspot=${h.id}`);
    },
    onError: (err) => {
      toast.error(err.message || "Failed to update hotspot");
    },
  });

  const onSubmit = (data: UpdateForm) => {
    if (data.hotspotEndDate <= data.hotspotStartDate) {
      setError("hotspotEndDate", {
        message: "End date must be after start date",
      });
      toast.error("End date must be after start date");
      return;
    }

    update.mutate({
      hotspotId: h.id,
      scope: data.scope,
      hotspotStartDate: data.hotspotStartDate,
      hotspotEndDate: data.hotspotEndDate,
      dropEveryDays: data.dropEveryDays,
      pinDurationDays: data.pinDurationDays,
      autoCollect: data.autoCollect,
      multiPin: data.multiPin,
      collectGame: data.collectGame,
      ...(lookChanged ? { look } : {}),
      // Only when changed: an unchanged layer leaves the drops alone.
      ...(data.layerId !== h.layerId ? { layerId: data.layerId ?? null } : {}),
      details: {
        title: data.title,
        description: data.description ?? null,
        // An empty field means none (the server wants a URL or null).
        image: data.image || null,
        link: data.url || null,
        type: data.type,
        limit: data.limit,
      },
    });
  };

  const feature = h.geoJson as unknown as StoredFeature | null;
  const stats = h.stats;

  const actions = (
    <>
      <Button
        data-cancel
        type="button"
        variant="ghost"
        onClick={() => (card ? card.onClose() : router.push(`${map}?hotspot=${h.id}`))}
      >
        Cancel
      </Button>
      <Button type="submit" disabled={update.isPending || (!isDirty && !lookChanged)}>
        {update.isPending && <Loader2 className="animate-spin" />}
        {update.isPending ? "Saving…" : "Save changes"}
      </Button>
    </>
  );

  return (
    <FormProvider {...methods}>
      <FormPage
        title={`Edit ${template?.title ?? "hotspot"}`}
        icon={Hexagon}
        description="Update the drop schedule, collection rules, or pin template."
        back={{ href: manage, label: "Hotspots" }}
        actions={actions}
        cardTabs={CARD_TABS}
        validateStep={(id) => methods.trigger([...EDIT_HOTSPOT_STEP_FIELDS[id as StepId]] as never)}
        saveOnEveryStep
        onSubmit={handleSubmit(onSubmit, toastFormErrors)}
        aside={
          <aside className="space-y-4">
            {feature && (
              <div className="bg-card border-foreground/10 space-y-2 rounded-[1.4rem] border-2 p-4">
                <p className="font-hud text-muted-foreground text-xs font-semibold tracking-wider uppercase">
                  Area
                </p>
                <AreaPreview feature={feature} />
                <p className="text-muted-foreground text-xs">
                  <AreaSize
                    feature={feature}
                    shape={
                      (h.shape.toLowerCase() as "circle" | "rectangle" | "polygon") ?? "polygon"
                    }
                  />
                </p>
              </div>
            )}

            <div className="bg-card border-foreground/10 space-y-3 rounded-[1.4rem] border-2 p-4">
              <p className="font-hud text-muted-foreground text-xs font-semibold tracking-wider uppercase">
                Stats
              </p>
              <div className="grid grid-cols-3 divide-x rounded-lg border text-center">
                <div className="p-2">
                  <p className="font-hud text-lg font-bold">{stats.drops}</p>
                  <p className="text-muted-foreground text-[11px]">Drops</p>
                </div>
                <div className="p-2">
                  <p className="font-hud text-primary text-lg font-bold">{stats.live}</p>
                  <p className="text-muted-foreground text-[11px]">Live</p>
                </div>
                <div className="p-2">
                  <p className="font-hud text-lg font-bold">{stats.collected}</p>
                  <p className="text-muted-foreground text-[11px]">Collected</p>
                </div>
              </div>
            </div>
          </aside>
        }
      >
        {/* Pin template */}
        <FormSection
          tab="details"
          title="Pin details"
          icon={Tag}
          description="What every pin this hotspot drops says."
        >
          <Field label="Title" required error={errors.title?.message}>
            <Input {...register("title")} placeholder="e.g. Daily Coffee Reward" />
          </Field>

          <Field label="Description" error={errors.description?.message}>
            <Textarea
              {...register("description")}
              rows={3}
              placeholder="Tell fans what they can collect here..."
            />
          </Field>

          <Field label="Link" error={errors.url?.message} hint="Where the pin sends fans.">
            <Input {...register("url")} type="url" placeholder="https://example.com" />
          </Field>

          <LayerField
            creatorId={h.creatorId}
            hint="The hotspot and all its drops, past and future, move to this layer."
          />
        </FormSection>

        <PinLookSection
          tab="look"
          value={look}
          onChange={(next) => {
            setLook(next);
            setLookChanged(true);
          }}
          autoCollect={Boolean(values.autoCollect)}
          pinImage={values.image || null}
          creatorId={h.creatorId}
          brandImage={h.creator?.profileUrl ?? null}
        >
          <ImageUploadField
            value={values.image}
            onChange={(url) => setValue("image", url, { shouldValidate: true })}
          />
        </PinLookSection>

        <FormSection
          tab="collect"
          title="Collect"
          icon={Repeat}
          description="How fans collect its pins, and how many can."
        >
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-lg border p-3">
              <div>
                <Label htmlFor="auto-collect-switch" className="text-sm font-medium">
                  Auto-collect
                </Label>
                <p className="text-muted-foreground text-xs">
                  Fans collect pins automatically when walking within GPS range.
                </p>
              </div>
              <Switch
                id="auto-collect-switch"
                checked={values.autoCollect}
                onCheckedChange={(c) => setValue("autoCollect", c, { shouldValidate: true })}
              />
            </div>

            {!values.autoCollect && <CollectGameField />}

            <Field
              label="Collection limit"
              htmlFor="limit"
              required={!unlimited}
              optional={false}
              error={errors.limit?.message}
            >
              <div className="space-y-2">
                <Input
                  id="limit"
                  type="number"
                  min={1}
                  disabled={unlimited}
                  value={unlimited || Number.isNaN(values.limit) ? "" : values.limit}
                  onChange={(e) =>
                    setValue("limit", e.target.value === "" ? NaN : Number(e.target.value), {
                      shouldDirty: true,
                      shouldValidate: true,
                    })
                  }
                  placeholder={unlimited ? "Unlimited" : "e.g. 100"}
                />
                <label className="text-muted-foreground flex w-fit cursor-pointer items-center gap-2 text-xs font-medium">
                  <Switch
                    checked={unlimited}
                    onCheckedChange={(on) =>
                      setValue("limit", on ? UNLIMITED_COLLECTIONS : NaN, {
                        shouldDirty: true,
                        shouldValidate: on,
                      })
                    }
                    aria-label="Unlimited collections"
                  />
                  Unlimited
                </label>
              </div>
            </Field>
            <MultiPinRow />
          </div>
        </FormSection>

        {/* Drop schedule */}
        <FormSection
          tab="schedule"
          title="Drop schedule"
          icon={CalendarClock}
          description="When the hotspot runs and how often it drops a new pin."
        >
          <div className="grid gap-4 @md:grid-cols-2">
            <Field label="Starts" required error={errors.hotspotStartDate?.message}>
              <Input
                type="datetime-local"
                value={toInput(values.hotspotStartDate)}
                onChange={(e) => {
                  const d = e.target.value ? new Date(e.target.value) : undefined;
                  if (d) setValue("hotspotStartDate", d, { shouldValidate: true });
                }}
              />
            </Field>

            <Field label="Ends" required error={errors.hotspotEndDate?.message}>
              <Input
                type="datetime-local"
                value={toInput(values.hotspotEndDate)}
                onChange={(e) => {
                  const d = e.target.value ? new Date(e.target.value) : undefined;
                  if (d) setValue("hotspotEndDate", d, { shouldValidate: true });
                }}
              />
            </Field>

            <Field label="Drop frequency" required error={errors.dropEveryDays?.message}>
              <Select
                value={String(values.dropEveryDays)}
                onValueChange={(v) =>
                  setValue("dropEveryDays", Number(v), { shouldValidate: true })
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {DROP_EVERY.map(([days, label]) => (
                    <SelectItem key={days} value={String(days)}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>

            <Field label="Pin lifetime" required error={errors.pinDurationDays?.message}>
              <Select
                value={String(values.pinDurationDays)}
                onValueChange={(v) =>
                  setValue("pinDurationDays", Number(v), { shouldValidate: true })
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {LIFETIME.map(([days, label]) => (
                    <SelectItem key={days} value={String(days)}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>

          <Field
            label="Apply changes to"
            hint="Choose whether modifications affect only upcoming drops or all past and upcoming drops."
          >
            <div className="grid gap-2 @md:grid-cols-2">
              {[
                {
                  id: "future_drops",
                  label: "Future drops only",
                  desc: "Keep past drops unchanged; apply new timing to future drops",
                },
                {
                  id: "all_drops",
                  label: "All drops",
                  desc: "Cascade settings to existing drops as well as future drops",
                },
              ].map((opt) => (
                <label
                  key={opt.id}
                  className={cn(
                    "flex cursor-pointer flex-col gap-1 rounded-lg border p-3 transition-colors",
                    values.scope === opt.id
                      ? "border-primary bg-primary/5"
                      : "border-border hover:bg-muted/40",
                  )}
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="scope"
                      value={opt.id}
                      checked={values.scope === opt.id}
                      onChange={() =>
                        setValue("scope", opt.id as "future_drops" | "all_drops", {
                          shouldValidate: true,
                        })
                      }
                      className="accent-primary"
                    />
                    <span className="text-sm font-medium">{opt.label}</span>
                  </div>
                  <span className="text-muted-foreground text-xs">{opt.desc}</span>
                </label>
              ))}
            </div>
          </Field>
          <PinKindField landmark={false} />
        </FormSection>
      </FormPage>
    </FormProvider>
  );
}
