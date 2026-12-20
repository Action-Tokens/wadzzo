"use client";

import { Loader2, PartyPopper, Snowflake, type LucideIcon } from "lucide-react";
import { useState } from "react";
import toast from "react-hot-toast";

import { Switch } from "@wadzzo/ui/components/switch";
import { Button } from "@wadzzo/ui/poster/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@wadzzo/ui/poster/dialog";
import { Input } from "@wadzzo/ui/poster/input";
import {
  activeSeasonalTheme,
  SEASONAL_THEME_LABELS,
  validSeasonalThemeDates,
  type SeasonalThemeId,
  type SeasonalThemes,
} from "@wadzzo/utils/seasonal-themes";
import { Field } from "~/ui/form-page";
import { api } from "~/utils/api";

const THEMES: { id: SeasonalThemeId; icon: LucideIcon; description: string }[] = [
  {
    id: "christmas",
    icon: Snowflake,
    description: "Snow in the platform's colours, lights along the top and Santa's sleigh.",
  },
  {
    id: "newYear",
    icon: PartyPopper,
    description:
      "Fireworks, gold sparkles and a “Happy New Year” greeting. Shows instead of Christmas where the dates overlap.",
  },
];

/** What a platform shows today, for its row on Admin › Platforms. */
export function seasonSummary(themes: SeasonalThemes | undefined) {
  if (!themes) return "—";
  const showing = activeSeasonalTheme(themes);
  if (showing) return `${SEASONAL_THEME_LABELS[showing]} showing`;
  const on = (Object.keys(SEASONAL_THEME_LABELS) as SeasonalThemeId[]).filter(
    (id) => themes[id].enabled,
  );
  return on.length ? `${on.map((id) => SEASONAL_THEME_LABELS[id]).join(", ")} scheduled` : "Off";
}

/**
 * Admin › Platforms › Holiday decorations: switch a platform's Christmas and New Year
 * decorations on or off, on its web, brand panel and mobile app, and set the days they show.
 */
export function PlatformSeasonsDialog({
  platform,
  saved,
  onClose,
}: {
  platform: { id: string; name: string };
  saved: SeasonalThemes;
  onClose: () => void;
}) {
  const utils = api.useUtils();
  const [form, setForm] = useState(saved);
  const save = api.admin.platforms.saveSeasonalThemes.useMutation({
    onSuccess: () => {
      toast.success("Holiday decorations saved");
      void utils.admin.platforms.seasonalThemes.invalidate();
      onClose();
    },
    onError: (e) => toast.error(e.message),
  });
  const valid = THEMES.every((theme) => validSeasonalThemeDates(form[theme.id]));
  const set = (id: SeasonalThemeId, patch: Partial<SeasonalThemes[SeasonalThemeId]>) =>
    setForm({ ...form, [id]: { ...form[id], ...patch } });

  return (
    <Dialog open onOpenChange={(o) => !o && !save.isPending && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) save.mutate({ platformId: platform.id, ...form });
          }}
        >
          <DialogHeader>
            <DialogTitle className="font-hud">Holiday decorations · {platform.name}</DialogTitle>
            <DialogDescription>
              On this platform&apos;s sites and in the app. Each visitor&apos;s own date counts, and
              they can still turn the decorations off for themselves.
            </DialogDescription>
          </DialogHeader>
          <div className="my-5 grid gap-5">
            {THEMES.map((theme) => {
              const value = form[theme.id];
              const datesOk = validSeasonalThemeDates(value);
              return (
                <fieldset key={theme.id} className="grid gap-3 rounded-xl border p-4">
                  <legend className="sr-only">{SEASONAL_THEME_LABELS[theme.id]}</legend>
                  <label className="flex items-start gap-3">
                    <theme.icon className="text-primary mt-0.5 size-5 shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{SEASONAL_THEME_LABELS[theme.id]}</span>
                      <span className="text-muted-foreground block text-xs">
                        {theme.description}
                      </span>
                    </span>
                    <Switch
                      checked={value.enabled}
                      onCheckedChange={(enabled) => set(theme.id, { enabled })}
                    />
                  </label>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="First day" htmlFor={`pf-${theme.id}-start`}>
                      <Input
                        id={`pf-${theme.id}-start`}
                        type="date"
                        value={value.startsOn}
                        onChange={(e) => set(theme.id, { startsOn: e.target.value })}
                      />
                    </Field>
                    <Field
                      label="Last day"
                      htmlFor={`pf-${theme.id}-end`}
                      error={datesOk ? undefined : "On or after the first day"}
                    >
                      <Input
                        id={`pf-${theme.id}-end`}
                        type="date"
                        value={value.endsOn}
                        onChange={(e) => set(theme.id, { endsOn: e.target.value })}
                      />
                    </Field>
                  </div>
                </fieldset>
              );
            })}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose} disabled={save.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid || save.isPending}>
              {save.isPending && <Loader2 className="animate-spin" />}
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
