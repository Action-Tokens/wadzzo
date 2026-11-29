"use client";

import { Loader2, Upload } from "lucide-react";
import { useRef, useState } from "react";
import toast from "react-hot-toast";

import {
  isAllowedStyleUrl,
  SOURCE_KIND_NAMES,
  SOURCE_KINDS,
  THEMES,
  type SourceInput,
  type SourceKind,
  type StyleSpecification,
} from "@wadzzo/map-style";
import { Label } from "@wadzzo/ui/components/label";
import { Input } from "@wadzzo/ui/poster/fields";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@wadzzo/ui/poster/select";

import { useS3Upload } from "~/ui/upload/use-s3-upload";

import { useEditor } from "../state/editor-store";

/** Changes the doc's sources in light and dark together (one undo step). */
export function applyToBoth(op: (style: StyleSpecification) => void) {
  useEditor.getState().apply((d) => {
    for (const t of THEMES) op(d.styles[t]);
  });
}

/** GeoJSON files bigger than this make the map slow to open for viewers. */
const MAX_GEOJSON_BYTES = 20 * 1024 * 1024;
const GEOJSON_TYPES = new Set([
  "FeatureCollection",
  "Feature",
  "Point",
  "MultiPoint",
  "LineString",
  "MultiLineString",
  "Polygon",
  "MultiPolygon",
  "GeometryCollection",
]);

const PLACEHOLDER: Record<SourceKind, string> = {
  vector: "mapbox.mapbox-streets-v8 or owner.tileset-id",
  raster: "mapbox.satellite, or https://…/{z}/{x}/{y}.png",
  "raster-dem": "mapbox.mapbox-terrain-dem-v1",
  geojson: "Upload a .geojson file",
};

/**
 * Why a data address won't load for viewers (null when it will): only Mapbox and files uploaded
 * here are allowed (the server checks the same on save).
 */
export function addressProblem(input: SourceInput, uploadedHost: string | null): string | null {
  const url = input.url.trim();
  if (!url || /^[\w-]+\.[\w.-]+$/.test(url)) return null;
  return isAllowedStyleUrl(url, uploadedHost ? [uploadedHost] : [])
    ? null
    : "Only Mapbox addresses and files uploaded here can be used on a map";
}

/** The kind, address, tile size and zoom range of a source; GeoJSON is uploaded. */
export function SourceFields({
  value,
  onChange,
  kindLocked,
  onUploadedHost,
}: {
  value: SourceInput;
  onChange: (next: SourceInput) => void;
  kindLocked?: boolean;
  onUploadedHost: (host: string) => void;
}) {
  const upload = useS3Upload("blobUploader");
  const file = useRef<HTMLInputElement>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const tiled = value.kind !== "geojson";

  const pick = async (f: File) => {
    if (f.size > MAX_GEOJSON_BYTES) return toast.error("That file is over 20 MB");
    let parsed: { type?: unknown };
    try {
      parsed = JSON.parse(await f.text()) as { type?: unknown };
    } catch {
      return toast.error("That file isn't valid JSON");
    }
    if (typeof parsed.type !== "string" || !GEOJSON_TYPES.has(parsed.type))
      return toast.error("That file isn't GeoJSON");
    try {
      const named = f.name.replace(/\.(geo)?json$/i, "") || "data";
      const sent = await upload.upload(
        new File([await f.text()], `${named}.geojson`, { type: "application/geo+json" }),
      );
      onUploadedHost(new URL(sent.url).hostname);
      setFileName(f.name);
      onChange({ ...value, url: sent.url });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Upload failed");
    }
  };

  const num = (v: string) => (v.trim() === "" ? undefined : Number(v));

  return (
    <div className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="src-kind">Kind</Label>
        <Select
          value={value.kind}
          disabled={kindLocked}
          onValueChange={(k) => onChange({ kind: k as SourceKind, url: "" })}
        >
          <SelectTrigger id="src-kind" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {SOURCE_KINDS.map((k) => (
              <SelectItem key={k} value={k}>
                {SOURCE_KIND_NAMES[k]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {value.kind === "geojson" ? (
        <div className="space-y-1.5">
          <Label>File</Label>
          <button
            type="button"
            disabled={upload.busy}
            onClick={() => file.current?.click()}
            className="hover:bg-foreground/5 flex w-full items-center gap-2 rounded-md border border-dashed px-3 py-3 text-left text-sm"
          >
            {upload.busy ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Upload className="size-4" />
            )}
            <span className="min-w-0 flex-1 truncate">
              {upload.busy
                ? `Uploading… ${upload.progress}%`
                : (fileName ?? (value.url ? value.url.split("/").pop() : "Choose a .geojson file"))}
            </span>
          </button>
          <input
            ref={file}
            type="file"
            accept=".geojson,.json,application/geo+json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void pick(f);
            }}
          />
          <p className="text-muted-foreground text-[11px]">
            Up to 20 MB. It&apos;s stored with your files and loaded by the map as it is.
          </p>
        </div>
      ) : (
        <div className="space-y-1.5">
          <Label htmlFor="src-url">Tileset or address</Label>
          <Input
            id="src-url"
            value={value.url}
            placeholder={PLACEHOLDER[value.kind]}
            className="font-mono text-xs"
            onChange={(e) => onChange({ ...value, url: e.target.value })}
          />
        </div>
      )}
      {tiled && (
        <div className="grid grid-cols-3 gap-2">
          {value.kind !== "vector" && (
            <div className="space-y-1.5">
              <Label htmlFor="src-ts">Tile size</Label>
              <Select
                value={String(value.tileSize ?? (value.kind === "raster-dem" ? 512 : 256))}
                onValueChange={(v) => onChange({ ...value, tileSize: Number(v) })}
              >
                <SelectTrigger id="src-ts" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="256">256</SelectItem>
                  <SelectItem value="512">512</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="src-min">Min zoom</Label>
            <Input
              id="src-min"
              type="number"
              min={0}
              max={22}
              value={value.minzoom ?? ""}
              placeholder="0"
              onChange={(e) => onChange({ ...value, minzoom: num(e.target.value) })}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="src-max">Max zoom</Label>
            <Input
              id="src-max"
              type="number"
              min={0}
              max={22}
              value={value.maxzoom ?? ""}
              placeholder="22"
              onChange={(e) => onChange({ ...value, maxzoom: num(e.target.value) })}
            />
          </div>
        </div>
      )}
    </div>
  );
}
