"use client";

import { format } from "date-fns";
import { ImagePlus, Trash2 } from "lucide-react";

import type { CardField } from "@wadzzo/agent-contract";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@wadzzo/ui/components/select";
import { Switch } from "@wadzzo/ui/components/switch";
import { cn } from "@wadzzo/ui/lib/cn";
import { Button } from "@wadzzo/ui/poster/button";
import { Input } from "@wadzzo/ui/poster/input";
import { Textarea } from "@wadzzo/ui/poster/textarea";

import type { UploadEndpoint } from "@wadzzo/storage";

import { ENDPOINT_ACCEPT } from "~/ui/upload/accept";
import { Dropzone } from "~/ui/upload/dropzone";
import { MultiDropzone } from "~/ui/upload/multi-dropzone";

/** "not_for_sale" → "Not for sale". */
export function choiceLabel(value: string): string {
  if (value === "THREE_D") return "3D model";
  const text = value
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z0-9])/g, "$1 $2")
    .toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The labels of required boxes still empty (boxes shown but not edited don't count). */
export function missingFields(
  fields: readonly CardField[],
  value: Record<string, unknown>,
): string[] {
  return fields
    .filter((f) => f.required && f.kind !== "summary" && f.kind !== "switch")
    .filter((f) => {
      const v = value[f.key];
      return v === undefined || v === null || (typeof v === "string" && !v.trim());
    })
    .map((f) => f.label);
}

/** Where a file of this media type is uploaded (an item's content); a picture by default. */
export function mediaEndpoint(type: unknown): UploadEndpoint {
  return type === "VIDEO"
    ? "videoUploader"
    : type === "MUSIC"
      ? "musicUploader"
      : type === "THREE_D"
        ? "modelUploader"
        : "imageUploader";
}

/** An attachment's media type from its file type; null: not a picture, video or music. */
export function mediaTypeOf(mime: string): "IMAGE" | "VIDEO" | "MUSIC" | null {
  if (mime.startsWith("image/")) return "IMAGE";
  if (mime.startsWith("video/")) return "VIDEO";
  if (mime.startsWith("audio/")) return "MUSIC";
  return null;
}

/** What a post's or bounty's attachments box takes: pictures, videos and music. */
export const ATTACHMENT_ACCEPT = [
  ENDPOINT_ACCEPT.imageUploader.accept,
  ENDPOINT_ACCEPT.videoUploader.accept,
  ENDPOINT_ACCEPT.musicUploader.accept,
].join(",");

type Attachment = { url: string; type: string };
const attachments = (v: unknown): Attachment[] =>
  Array.isArray(v)
    ? v.filter(
        (m): m is Attachment =>
          typeof m === "object" && m !== null && typeof (m as Attachment).url === "string",
      )
    : [];

/** More choices than this: a dropdown, not a row of buttons. */
export const MAX_CHOICE_BUTTONS = 8;

/** A value the card shows but doesn't edit, in plain words. */
export function summaryText(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (Array.isArray(value)) return value.length === 1 ? "1 item" : `${value.length} items`;
  if (typeof value === "object") return "Set";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string" || typeof value === "number") return String(value);
  return "—";
}

const toLocalInput = (v: unknown) => {
  if (typeof v !== "string" && !(v instanceof Date)) return "";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? "" : format(d, "yyyy-MM-dd'T'HH:mm");
};
const toText = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v) : "");

/**
 * The boxes of an assistant change (docs/assistant), from the function's own input: the brand
 * edits them before confirming. Every change reports the whole input.
 */
export function ActionFields({
  fields,
  value,
  onChange,
  disabled,
}: {
  fields: CardField[];
  value: Record<string, unknown>;
  onChange: (next: Record<string, unknown>) => void;
  disabled: boolean;
}) {
  const set = (key: string, v: unknown) => onChange({ ...value, [key]: v });
  return (
    <div className="grid grid-cols-2 gap-2 px-3 py-2.5">
      {fields.map((f) => {
        const id = `action-${f.key}`;
        const v = value[f.key];
        const label = (
          <span className="text-muted-foreground text-[11px] font-medium">
            {f.label}
            {!f.required && " (optional)"}
          </span>
        );
        switch (f.kind) {
          case "switch":
            return (
              <label
                key={f.key}
                htmlFor={id}
                className="col-span-2 flex items-center justify-between gap-2 text-xs font-medium"
              >
                {f.label}
                <Switch
                  id={id}
                  checked={Boolean(v)}
                  onCheckedChange={(c) => set(f.key, c)}
                  disabled={disabled}
                />
              </label>
            );
          case "choice":
            if ((f.options?.length ?? 0) > MAX_CHOICE_BUTTONS)
              return (
                <div key={f.key} className="col-span-2 space-y-1">
                  {label}
                  <Select
                    value={typeof v === "string" ? v : undefined}
                    onValueChange={(o) => set(f.key, o)}
                    disabled={disabled}
                  >
                    <SelectTrigger className="h-8 w-full text-sm" aria-label={f.label}>
                      <SelectValue placeholder="Choose…" />
                    </SelectTrigger>
                    <SelectContent>
                      {f.options?.map((o) => (
                        <SelectItem key={o} value={o}>
                          {choiceLabel(o)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              );
            return (
              <div key={f.key} className="col-span-2 space-y-1">
                {label}
                <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={f.label}>
                  {f.options?.map((o) => (
                    <Button
                      key={o}
                      type="button"
                      size="sm"
                      role="radio"
                      aria-checked={v === o}
                      variant={v === o ? "default" : "outline"}
                      className="h-8 rounded-full"
                      onClick={() => set(f.key, o)}
                      disabled={disabled}
                    >
                      {choiceLabel(o)}
                    </Button>
                  ))}
                </div>
              </div>
            );
          case "media":
            return (
              <div key={f.key} className="col-span-2 space-y-1">
                {label}
                <Dropzone
                  // A new kind of file: start a new box.
                  key={String(f.typeKey ? value[f.typeKey] : "")}
                  endpoint={mediaEndpoint(f.typeKey ? value[f.typeKey] : f.fileType)}
                  value={typeof v === "string" && v ? v : undefined}
                  disabled={disabled}
                  onChange={(url) => set(f.key, url ?? (f.required ? "" : null))}
                />
              </div>
            );
          case "medias": {
            const list = attachments(v);
            return (
              <div key={f.key} className="col-span-2 space-y-1.5">
                {label}
                {list.length > 0 && (
                  <ul className="space-y-1">
                    {list.map((m) => (
                      <li
                        key={m.url}
                        className="flex items-center gap-2 rounded-md border px-2 py-1 text-xs"
                      >
                        <span className="text-muted-foreground w-12 shrink-0">
                          {choiceLabel(m.type)}
                        </span>
                        <span className="min-w-0 flex-1 truncate">
                          {decodeURIComponent(m.url.split("/").pop() ?? m.url)}
                        </span>
                        {!disabled && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="size-6"
                            aria-label="Remove this file"
                            onClick={() =>
                              set(
                                f.key,
                                list.filter((x) => x.url !== m.url),
                              )
                            }
                          >
                            <Trash2 className="size-3.5" />
                          </Button>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                <MultiDropzone
                  showList={false}
                  disabled={disabled}
                  label="Add pictures, videos or music"
                  only={{ accept: ATTACHMENT_ACCEPT, hint: "Pictures, videos or music" }}
                  onUploaded={(files) =>
                    set(f.key, [
                      ...list,
                      ...files.flatMap((file) => {
                        const type = mediaTypeOf(file.type);
                        return type ? [{ url: file.url, type }] : [];
                      }),
                    ])
                  }
                />
              </div>
            );
          }
          case "picture":
            return (
              <div key={f.key} className="col-span-2 space-y-1">
                {label}
                {typeof v === "string" && v ? (
                  <div className="relative overflow-hidden rounded-md border">
                    {/* eslint-disable-next-line @next/next/no-img-element -- an uploaded picture */}
                    <img src={v} alt="" className="aspect-video w-full object-cover" />
                    {!disabled && (
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="bg-card absolute top-2 right-2 size-8"
                        aria-label={`Remove the ${f.label.toLowerCase()}`}
                        onClick={() => set(f.key, f.required ? "" : null)}
                      >
                        <Trash2 />
                      </Button>
                    )}
                  </div>
                ) : (
                  <Dropzone
                    endpoint="imageUploader"
                    shape="button"
                    icon={<ImagePlus className="size-4" />}
                    label={`Add ${f.label.toLowerCase()}`}
                    disabled={disabled}
                    value={undefined}
                    onChange={(url) => url && set(f.key, url)}
                  />
                )}
              </div>
            );
          case "summary":
            return (
              <div key={f.key} className="col-span-2 flex justify-between gap-2 text-xs">
                <span className="text-muted-foreground">{f.label}</span>
                <span className="truncate font-medium">{summaryText(v)}</span>
              </div>
            );
          case "textarea":
            return (
              <label key={f.key} htmlFor={id} className="col-span-2 space-y-1">
                {label}
                <Textarea
                  id={id}
                  rows={3}
                  className="text-sm"
                  maxLength={f.maxLength}
                  value={toText(v)}
                  onChange={(e) => set(f.key, e.target.value)}
                  disabled={disabled}
                />
              </label>
            );
          case "color":
            return (
              <label key={f.key} htmlFor={id} className="space-y-1">
                {label}
                <span className="flex items-center gap-2">
                  <input
                    id={id}
                    type="color"
                    className="h-8 w-10 cursor-pointer rounded border bg-transparent p-0.5"
                    value={typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v) ? v : "#000000"}
                    onChange={(e) => set(f.key, e.target.value)}
                    disabled={disabled}
                  />
                  <span className="text-muted-foreground font-mono text-xs">{toText(v)}</span>
                </span>
              </label>
            );
          default:
            return (
              <label
                key={f.key}
                htmlFor={id}
                className={cn("space-y-1", f.kind === "text" && "col-span-2")}
              >
                {label}
                <Input
                  id={id}
                  className="h-8 text-sm"
                  disabled={disabled}
                  type={
                    f.kind === "datetime"
                      ? "datetime-local"
                      : f.kind === "number"
                        ? "number"
                        : "text"
                  }
                  min={f.min}
                  max={f.max}
                  maxLength={f.maxLength}
                  value={f.kind === "datetime" ? toLocalInput(v) : toText(v)}
                  onChange={(e) => {
                    const raw = e.target.value;
                    if (f.kind === "number") set(f.key, raw === "" ? null : Number(raw));
                    else if (f.kind === "datetime")
                      set(f.key, raw ? new Date(raw).toISOString() : null);
                    else set(f.key, raw);
                  }}
                />
              </label>
            );
        }
      })}
    </div>
  );
}
