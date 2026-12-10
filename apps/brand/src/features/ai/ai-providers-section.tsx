"use client";

import { formatDistanceToNow } from "date-fns";
import {
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Loader2,
  RefreshCw,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { useState } from "react";
import toast from "react-hot-toast";

import {
  CURATED,
  KEY_STATUS_LABEL,
  modelFitsSlot,
  PROVIDER_INFO,
  PROVIDERS,
  providerServes,
  SLOT_INFO,
  SLOTS,
  type KeyStatus,
  type Provider,
  type Slot,
} from "@wadzzo/ai/catalog";
import { cn } from "@wadzzo/ui/lib/cn";
import { Button } from "@wadzzo/ui/poster/button";
import { Input } from "@wadzzo/ui/poster/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@wadzzo/ui/poster/select";
import { api, type RouterOutputs } from "~/utils/api";

type Overview = RouterOutputs["aiSettings"]["overview"];
type StoredKey = Overview["keys"][number];

const AUTO = "__auto";

/**
 * Settings → AI connections: the brand's own OpenAI / Gemini keys and which model each kind of
 * work uses. Without a working key, AI runs on the free daily allowance; admins always use the
 * platform's keys.
 */
export function AiProvidersSection() {
  const overview = api.aiSettings.overview.useQuery();
  const data = overview.data;
  if (overview.isLoading)
    return (
      <div className="text-muted-foreground flex items-center gap-2 text-sm">
        <Loader2 className="size-4 animate-spin" /> Loading AI providers…
      </div>
    );
  if (!data || (!data.isAdmin && !data.isBrand)) return null;

  return (
    <section className="space-y-4">
      <div>
        <h3 className="font-semibold">AI providers</h3>
        {data.isAdmin ? (
          <p className="text-muted-foreground text-sm">
            As an admin, your AI runs on the platform&apos;s keys, with no daily limit. Pick the
            models you want below.
          </p>
        ) : (
          <p className="text-muted-foreground text-sm">
            Connect your own OpenAI or Gemini key to use AI without a daily limit and choose the
            models. Without a working key you get {data.status.limit.text} free AI uses and{" "}
            {data.status.limit.image} images a day
            {data.status.unlimited
              ? ""
              : ` (${data.status.text} and ${data.status.image} left today)`}
            .
          </p>
        )}
      </div>

      {data.isAdmin ? (
        <PlatformKeys providers={data.platformProviders} />
      ) : (
        <>
          {!data.canStoreKeys && (
            <p className="flex items-start gap-2 rounded-md bg-amber-500/10 p-3 text-sm text-amber-700 dark:text-amber-300">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" />
              Saving AI keys isn&apos;t set up on this server yet, so the free daily uses apply.
            </p>
          )}
          <div className="grid gap-3 md:grid-cols-2">
            {PROVIDERS.map((p) => (
              <ProviderCard
                key={p}
                provider={p}
                stored={data.keys.find((k) => k.provider === p)}
                disabled={!data.canStoreKeys}
              />
            ))}
          </div>
        </>
      )}

      <ModelChoices data={data} />
    </section>
  );
}

function PlatformKeys({ providers }: { providers: Provider[] }) {
  return (
    <ul className="flex flex-wrap gap-2 text-sm">
      {PROVIDERS.map((p) => {
        const on = providers.includes(p);
        return (
          <li
            key={p}
            className={cn(
              "flex items-center gap-1.5 rounded-full border px-3 py-1",
              on ? "border-emerald-500/40" : "text-muted-foreground border-dashed",
            )}
          >
            {on ? (
              <CheckCircle2 className="size-3.5 text-emerald-600" />
            ) : (
              <KeyRound className="size-3.5" />
            )}
            {PROVIDER_INFO[p].label}: {on ? "platform key set" : "no platform key"}
          </li>
        );
      })}
    </ul>
  );
}

const STATUS_TONE: Record<KeyStatus, string> = {
  ok: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  invalid: "bg-red-500/10 text-red-700 dark:text-red-300",
  no_credits: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  error: "bg-muted text-muted-foreground",
};

function ProviderCard({
  provider,
  stored,
  disabled,
}: {
  provider: Provider;
  stored: StoredKey | undefined;
  disabled: boolean;
}) {
  const info = PROVIDER_INFO[provider];
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const save = api.aiSettings.saveKey.useMutation({
    onSuccess: (r) => {
      toast.success(`${info.label} key saved (…${r.last4})`);
      setValue("");
      setEditing(false);
    },
    onError: (e) => toast.error(e.message),
  });
  const test = api.aiSettings.testKey.useMutation({
    onSuccess: (r) =>
      r.status === "ok"
        ? toast.success(`${info.label} key works`)
        : toast.error(r.message ?? "Key rejected"),
    onError: (e) => toast.error(e.message),
  });
  const remove = api.aiSettings.removeKey.useMutation({
    onSuccess: () => toast.success(`${info.label} key removed`),
    onError: (e) => toast.error(e.message),
  });
  const status = stored?.status ?? "ok";
  const showForm = !stored || editing;

  return (
    <div className="border-foreground/10 space-y-3 rounded-xl border-2 p-3">
      <div className="flex items-center justify-between gap-2">
        <p className="font-medium">{info.label}</p>
        {stored ? (
          <span className={cn("rounded-full px-2 py-0.5 text-xs font-medium", STATUS_TONE[status])}>
            {KEY_STATUS_LABEL[status]}
          </span>
        ) : (
          <span className="text-muted-foreground text-xs">Not connected</span>
        )}
      </div>

      {stored && (
        <div className="text-muted-foreground space-y-0.5 text-xs">
          <p>
            Key ending <code className="text-foreground">…{stored.last4}</code>
            {stored.lastUsedAt &&
              ` · last used ${formatDistanceToNow(new Date(stored.lastUsedAt), { addSuffix: true })}`}
          </p>
          {stored.statusMessage && status !== "ok" && (
            <p className="text-amber-700 dark:text-amber-300">
              {stored.statusMessage} Until it works, your free daily uses are used instead.
            </p>
          )}
        </div>
      )}

      {showForm ? (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (value.trim()) save.mutate({ provider, apiKey: value.trim() });
          }}
        >
          <Input
            type="password"
            autoComplete="off"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={info.keyPlaceholder}
            disabled={disabled || save.isPending}
            aria-label={`${info.label} API key`}
          />
          <Button type="submit" size="sm" disabled={disabled || !value.trim() || save.isPending}>
            {save.isPending ? <Loader2 className="size-4 animate-spin" /> : "Save"}
          </Button>
          {stored && (
            <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          )}
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={test.isPending}
            onClick={() => test.mutate({ provider })}
          >
            {test.isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <RefreshCw className="size-4" />
            )}{" "}
            Test
          </Button>
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
            <KeyRound className="size-4" /> Replace
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={remove.isPending}
            onClick={() => {
              if (
                window.confirm(
                  `Remove your ${info.label} key? AI will use your free daily uses instead.`,
                )
              )
                remove.mutate({ provider });
            }}
          >
            <Trash2 className="size-4" /> Remove
          </Button>
        </div>
      )}

      {!stored && (
        <a
          href={info.keyUrl}
          target="_blank"
          rel="noreferrer"
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs underline"
        >
          Get a {info.label} key <ExternalLink className="size-3" />
        </a>
      )}
      <p className="text-muted-foreground text-xs">
        Stored encrypted; only the last 4 characters are ever shown. Usage is billed by {info.label}{" "}
        to your account.
      </p>
    </div>
  );
}

/** One row per kind of work: which provider and model it uses. */
function ModelChoices({ data }: { data: Overview }) {
  // Admins choose among the platform's providers; brands among those they have a key for.
  const available: Provider[] = data.isAdmin
    ? data.platformProviders
    : data.keys.map((k) => k.provider);
  if (!available.length) return null;
  return (
    <div className="space-y-2">
      <h4 className="text-sm font-semibold">Models</h4>
      <div className="divide-foreground/10 border-foreground/10 divide-y rounded-xl border-2">
        {SLOTS.map((slot) => (
          <ChoiceRow
            key={slot}
            slot={slot}
            providers={available.filter((p) => providerServes(p, slot))}
            choice={data.choices.find((c) => c.slot === slot)}
            liveModels={(p) => data.keys.find((k) => k.provider === p)?.models ?? []}
          />
        ))}
      </div>
    </div>
  );
}

function ChoiceRow({
  slot,
  providers,
  choice,
  liveModels,
}: {
  slot: Slot;
  providers: Provider[];
  choice: { provider: string; model: string } | undefined;
  liveModels: (p: Provider) => string[];
}) {
  const set = api.aiSettings.setChoice.useMutation({ onError: (e) => toast.error(e.message) });
  const clear = api.aiSettings.clearChoice.useMutation({ onError: (e) => toast.error(e.message) });
  const provider = providers.find((p) => p === choice?.provider);
  const models = provider
    ? [
        ...new Set([
          ...CURATED[provider][slot],
          ...(slot === "map"
            ? []
            : liveModels(provider).filter((m) => modelFitsSlot(provider, m, slot))),
        ]),
      ]
    : [];
  const busy = set.isPending || clear.isPending;

  return (
    <div className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{SLOT_INFO[slot].label}</p>
        <p className="text-muted-foreground text-xs">
          {SLOT_INFO[slot].hint}
          {slot === "map" && " (OpenAI only for now; Gemini comes once it passes our tests)"}
        </p>
      </div>
      <Select
        value={provider ?? AUTO}
        disabled={busy}
        onValueChange={(v) => {
          if (v === AUTO) clear.mutate({ slot });
          else
            set.mutate({ slot, provider: v as Provider, model: CURATED[v as Provider][slot][0]! });
        }}
      >
        <SelectTrigger className="w-full sm:w-44">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={AUTO}>Automatic</SelectItem>
          {providers.map((p) => (
            <SelectItem key={p} value={p}>
              {PROVIDER_INFO[p].label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select
        value={provider ? choice?.model : AUTO}
        disabled={busy || !provider}
        onValueChange={(m) => provider && set.mutate({ slot, provider, model: m })}
      >
        <SelectTrigger className="w-full sm:w-56">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {!provider && <SelectItem value={AUTO}>Default model</SelectItem>}
          {models.map((m) => (
            <SelectItem key={m} value={m}>
              {m}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
