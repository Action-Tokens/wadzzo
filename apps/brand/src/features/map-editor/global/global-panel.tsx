"use client";

import type mapboxgl from "mapbox-gl";
import {
  ChevronDown,
  CloudRain,
  CloudSnow,
  FileCog,
  Globe,
  Mountain,
  Sun,
  Sunrise,
} from "lucide-react";
import toast from "react-hot-toast";
import { useState, type ReactNode } from "react";

import {
  glyphsProblem,
  hasImports,
  IMPORTABLE_BASEMAPS,
  MAPBOX_GLYPHS,
  setTerrain,
  spriteProblem,
  type StyleSpecification,
} from "@wadzzo/map-style";
import { Switch } from "@wadzzo/ui/components/switch";
import { cn } from "@wadzzo/ui/lib/cn";

import { isTerrainBlocked, TERRAIN_BLOCKED_NOTE } from "../map-canvas";
import { useStyleEdit } from "../simple/use-style-edit";
import { useEditor } from "../state/editor-store";
import { ThemeScope } from "../ui/theme-scope";
import { ColorControl, ControlRow, EnumControl, SliderControl, TextControl } from "../ui/controls";

/** The style's root, loosely typed: these keys hold plain values or expressions. */
type Root = Record<string, unknown>;
type Props = Record<string, unknown>;

const num = (v: unknown, d: number) => (typeof v === "number" ? v : d);
const col = (v: unknown, d: string) => (typeof v === "string" ? v : d);
const pair = (v: unknown, d: [number, number]): [number, number] =>
  Array.isArray(v) && typeof v[0] === "number" && typeof v[1] === "number" ? [v[0], v[1]] : d;

export const PROJECTIONS = [
  "mercator",
  "globe",
  "albers",
  "equalEarth",
  "equirectangular",
  "lambertConformalConic",
  "naturalEarth",
  "winkelTripel",
] as const;

const PROJECTION_NAMES: Record<string, string> = {
  mercator: "Mercator",
  globe: "Globe",
  albers: "Albers",
  equalEarth: "Equal Earth",
  equirectangular: "Equirectangular",
  lambertConformalConic: "Lambert conformal conic",
  naturalEarth: "Natural Earth",
  winkelTripel: "Winkel tripel",
};

/** Starting values when a section is turned on (Mapbox's own defaults, made visible). */
export const GLOBAL_DEFAULTS = {
  fog: {
    range: [0.5, 10],
    color: "#ffffff",
    "high-color": "#245cdf",
    "space-color": "#0b0b19",
    "horizon-blend": 0.1,
    "star-intensity": 0.15,
  },
  lights: [
    { id: "ambient", type: "ambient", properties: { color: "#ffffff", intensity: 0.8 } },
    {
      id: "directional",
      type: "directional",
      properties: {
        color: "#ffffff",
        intensity: 0.2,
        direction: [210, 30],
        "cast-shadows": true,
      },
    },
  ],
  snow: {
    density: 0.85,
    intensity: 1,
    color: "#ffffff",
    opacity: 1,
    vignette: 0.3,
    "vignette-color": "#ffffff",
    direction: [0, 50],
    "flake-size": 0.71,
  },
  rain: {
    density: 0.5,
    intensity: 1,
    color: "#919191",
    opacity: 0.19,
    vignette: 0.3,
    "vignette-color": "#ffffff",
    direction: [0, 80],
    "droplet-size": [2.6, 18.2],
    "distortion-strength": 0.7,
  },
} as const;

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** One of Studio's Global rows: an icon, a name, an on/off switch, and its options when open. */
function GlobalSection({
  icon,
  title,
  on,
  onToggle,
  summary,
  children,
}: {
  icon: ReactNode;
  title: string;
  on: boolean;
  onToggle?: (on: boolean) => void;
  summary?: string;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const expandable = Boolean(children) && on;
  return (
    <section className="border-b">
      <div className="flex h-11 items-center gap-2 px-3">
        <button
          type="button"
          aria-expanded={expandable ? open : undefined}
          disabled={!expandable}
          onClick={() => setOpen((o) => !o)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left disabled:cursor-default"
        >
          <ChevronDown
            className={cn(
              "size-3.5 shrink-0 transition-transform",
              !(expandable && open) && "-rotate-90",
              !expandable && "opacity-30",
            )}
          />
          <span className="text-muted-foreground shrink-0">{icon}</span>
          <span className="truncate text-[13px] font-semibold">{title}</span>
          {summary && <span className="text-muted-foreground truncate text-[12px]">{summary}</span>}
        </button>
        {onToggle && (
          <Switch
            checked={on}
            onCheckedChange={(v) => {
              onToggle(v);
              if (v) setOpen(true);
            }}
            aria-label={`${title} on or off`}
          />
        )}
      </div>
      {expandable && open && <div className="space-y-3 px-4 pt-1 pb-4">{children}</div>}
    </section>
  );
}

/** A 0–max slider row for a number property. */
function NumberRow({
  label,
  value,
  onChange,
  min = 0,
  max = 1,
  step = 0.01,
  hint,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  hint?: string;
}) {
  return (
    <ControlRow label={label} stacked hint={hint}>
      <SliderControl
        label={label}
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={onChange}
        format={(v) => (step >= 1 ? String(Math.round(v)) : v.toFixed(2))}
      />
    </ControlRow>
  );
}

function ColorRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <ControlRow label={label}>
      <ColorControl label={label} value={value} onChange={onChange} />
    </ControlRow>
  );
}

/**
 * Studio's Global tab: the settings for the whole map, not one layer. Projection, 3D lighting,
 * 3D terrain, atmosphere (fog and sky), snow and rain. Each is the style's own root property.
 */
export function GlobalPanel({ mapInstance }: { mapInstance: mapboxgl.Map | null }) {
  const style = useEditor((s) => s.doc?.styles[s.theme]);
  const edit = useStyleEdit();
  if (!style) return null;
  const root = style as unknown as Root;
  const terrainBlocked = isTerrainBlocked(mapInstance);
  const standard = hasImports(style);

  /** Sets `key` (or one property inside it) on the root; `undefined` removes it. */
  const setRoot = (key: string, value: unknown) =>
    edit(key, (s) => {
      const r = s as unknown as Root;
      if (value === undefined) delete r[key];
      else r[key] = clone(value);
    });
  const setProp = (key: string, prop: string, value: unknown) =>
    edit(`${key}.${prop}`, (s) => {
      const r = s as unknown as Root;
      const obj = (r[key] ?? {}) as Props;
      obj[prop] = value;
      r[key] = obj;
    });

  const projection = col((root.projection as Props | undefined)?.name, "mercator");
  const terrain = root.terrain as Props | undefined;
  const fog = root.fog as Props | undefined;
  const snow = root.snow as Props | undefined;
  const rain = root.rain as Props | undefined;
  const lights = root.lights as { id: string; type: string; properties?: Props }[] | undefined;
  const ambient = lights?.find((l) => l.type === "ambient");
  const directional = lights?.find((l) => l.type === "directional");

  const setLight = (id: string, prop: string, value: unknown) =>
    edit(`lights.${id}.${prop}`, (s) => {
      const list = (s as unknown as Root).lights as
        { id: string; properties?: Props }[] | undefined;
      const light = list?.find((l) => l.id === id);
      if (!light) return;
      light.properties = { ...light.properties, [prop]: value };
    });

  /** Numbers and colours that are expressions show the default; editing replaces them. */
  const fogRange = pair(fog?.range, [0.5, 10]);
  const snowDir = pair(snow?.direction, [0, 50]);
  const rainDir = pair(rain?.direction, [0, 80]);
  const lightDir = pair(directional?.properties?.direction, [210, 30]);

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <ThemeScope />

      <GlobalSection
        icon={<Globe className="size-4" />}
        title="Projection"
        on
        summary={PROJECTION_NAMES[projection] ?? projection}
      >
        <ControlRow label="Projection" stacked>
          <EnumControl
            label="Projection"
            value={projection}
            values={PROJECTIONS}
            names={PROJECTION_NAMES}
            onChange={(v) => setRoot("projection", { name: v })}
          />
        </ControlRow>
        <p className="text-muted-foreground text-[11px] leading-snug">
          Globe shows the earth as a sphere when zoomed out and turns flat as you zoom in.
        </p>
      </GlobalSection>

      <GlobalSection
        icon={<Sun className="size-4" />}
        title="3D lighting"
        on={Boolean(ambient && directional)}
        summary={lights ? undefined : standard ? "Basemap" : "Default"}
        onToggle={(v) => setRoot("lights", v ? GLOBAL_DEFAULTS.lights : undefined)}
      >
        {standard && (
          <p className="text-muted-foreground text-[11px] leading-snug">
            Replaces the basemap&apos;s light preset (Day, Dusk…) while on.
          </p>
        )}
        <h4 className="text-[11px] font-bold tracking-wide uppercase">Ambient</h4>
        <ColorRow
          label="Colour"
          value={col(ambient?.properties?.color, "#ffffff")}
          onChange={(v) => setLight(ambient!.id, "color", v)}
        />
        <NumberRow
          label="Intensity"
          value={num(ambient?.properties?.intensity, 0.8)}
          onChange={(v) => setLight(ambient!.id, "intensity", v)}
        />
        <h4 className="pt-1 text-[11px] font-bold tracking-wide uppercase">Directional (sun)</h4>
        <ColorRow
          label="Colour"
          value={col(directional?.properties?.color, "#ffffff")}
          onChange={(v) => setLight(directional!.id, "color", v)}
        />
        <NumberRow
          label="Intensity"
          value={num(directional?.properties?.intensity, 0.2)}
          onChange={(v) => setLight(directional!.id, "intensity", v)}
        />
        <NumberRow
          label="Direction"
          hint="Where the light comes from, clockwise from north"
          value={lightDir[0]}
          min={0}
          max={360}
          step={1}
          onChange={(v) => setLight(directional!.id, "direction", [v, lightDir[1]])}
        />
        <NumberRow
          label="Height"
          hint="0 is overhead, 90 is the horizon"
          value={lightDir[1]}
          min={0}
          max={90}
          step={1}
          onChange={(v) => setLight(directional!.id, "direction", [lightDir[0], v])}
        />
        <ControlRow label="Cast shadows">
          <Switch
            checked={directional?.properties?.["cast-shadows"] === true}
            onCheckedChange={(v) => setLight(directional!.id, "cast-shadows", v)}
            aria-label="Cast shadows"
          />
        </ControlRow>
      </GlobalSection>

      <GlobalSection
        icon={<Mountain className="size-4" />}
        title="3D terrain"
        on={Boolean(terrain)}
        onToggle={(v) => edit("terrain", (s) => setTerrain(s, v))}
      >
        {terrainBlocked && (
          <p className="rounded-md bg-amber-500/15 p-2 text-[11px] leading-snug">
            {TERRAIN_BLOCKED_NOTE}
          </p>
        )}
        <NumberRow
          label="Exaggeration"
          hint="How much hills and mountains are raised"
          value={num(terrain?.exaggeration, 1)}
          max={3}
          onChange={(v) => setProp("terrain", "exaggeration", v)}
        />
      </GlobalSection>

      <GlobalSection
        icon={<Sunrise className="size-4" />}
        title="Atmosphere"
        on={Boolean(fog)}
        summary={fog ? undefined : standard ? "Basemap" : "Off"}
        onToggle={(v) => setRoot("fog", v ? GLOBAL_DEFAULTS.fog : undefined)}
      >
        <ColorRow
          label="Fog colour"
          value={col(fog?.color, "#ffffff")}
          onChange={(v) => setProp("fog", "color", v)}
        />
        <ColorRow
          label="Sky colour"
          value={col(fog?.["high-color"], "#245cdf")}
          onChange={(v) => setProp("fog", "high-color", v)}
        />
        <ColorRow
          label="Space colour"
          value={col(fog?.["space-color"], "#0b0b19")}
          onChange={(v) => setProp("fog", "space-color", v)}
        />
        <NumberRow
          label="Horizon blend"
          value={num(fog?.["horizon-blend"], 0.1)}
          onChange={(v) => setProp("fog", "horizon-blend", v)}
        />
        <NumberRow
          label="Stars"
          value={num(fog?.["star-intensity"], 0.15)}
          onChange={(v) => setProp("fog", "star-intensity", v)}
        />
        <NumberRow
          label="Fog starts"
          value={fogRange[0]}
          min={-20}
          max={20}
          step={0.1}
          onChange={(v) => setProp("fog", "range", [Math.min(v, fogRange[1]), fogRange[1]])}
        />
        <NumberRow
          label="Fully foggy at"
          value={fogRange[1]}
          min={-20}
          max={20}
          step={0.1}
          onChange={(v) => setProp("fog", "range", [fogRange[0], Math.max(v, fogRange[0])])}
        />
      </GlobalSection>

      <GlobalSection
        icon={<CloudSnow className="size-4" />}
        title="Snow"
        on={Boolean(snow)}
        onToggle={(v) => setRoot("snow", v ? GLOBAL_DEFAULTS.snow : undefined)}
      >
        <NumberRow
          label="Density"
          value={num(snow?.density, 0.85)}
          onChange={(v) => setProp("snow", "density", v)}
        />
        <NumberRow
          label="Intensity"
          value={num(snow?.intensity, 1)}
          onChange={(v) => setProp("snow", "intensity", v)}
        />
        <ColorRow
          label="Colour"
          value={col(snow?.color, "#ffffff")}
          onChange={(v) => setProp("snow", "color", v)}
        />
        <NumberRow
          label="Opacity"
          value={num(snow?.opacity, 1)}
          onChange={(v) => setProp("snow", "opacity", v)}
        />
        <NumberRow
          label="Flake size"
          value={num(snow?.["flake-size"], 0.71)}
          max={5}
          onChange={(v) => setProp("snow", "flake-size", v)}
        />
        <NumberRow
          label="Vignette"
          value={num(snow?.vignette, 0.3)}
          onChange={(v) => setProp("snow", "vignette", v)}
        />
        <NumberRow
          label="Wind direction"
          value={snowDir[0]}
          max={360}
          step={1}
          onChange={(v) => setProp("snow", "direction", [v, snowDir[1]])}
        />
        <NumberRow
          label="Fall angle"
          value={snowDir[1]}
          max={90}
          step={1}
          onChange={(v) => setProp("snow", "direction", [snowDir[0], v])}
        />
      </GlobalSection>

      <GlobalSection
        icon={<CloudRain className="size-4" />}
        title="Rain"
        on={Boolean(rain)}
        onToggle={(v) => setRoot("rain", v ? GLOBAL_DEFAULTS.rain : undefined)}
      >
        <NumberRow
          label="Density"
          value={num(rain?.density, 0.5)}
          onChange={(v) => setProp("rain", "density", v)}
        />
        <NumberRow
          label="Intensity"
          value={num(rain?.intensity, 1)}
          onChange={(v) => setProp("rain", "intensity", v)}
        />
        <ColorRow
          label="Colour"
          value={col(rain?.color, "#919191")}
          onChange={(v) => setProp("rain", "color", v)}
        />
        <NumberRow
          label="Opacity"
          value={num(rain?.opacity, 0.19)}
          onChange={(v) => setProp("rain", "opacity", v)}
        />
        <NumberRow
          label="Distortion"
          value={num(rain?.["distortion-strength"], 0.7)}
          onChange={(v) => setProp("rain", "distortion-strength", v)}
        />
        <NumberRow
          label="Vignette"
          value={num(rain?.vignette, 0.3)}
          onChange={(v) => setProp("rain", "vignette", v)}
        />
        <NumberRow
          label="Wind direction"
          value={rainDir[0]}
          max={360}
          step={1}
          onChange={(v) => setProp("rain", "direction", [v, rainDir[1]])}
        />
        <NumberRow
          label="Fall angle"
          value={rainDir[1]}
          max={90}
          step={1}
          onChange={(v) => setProp("rain", "direction", [rainDir[0], v])}
        />
      </GlobalSection>

      <StyleSettings style={style} />
    </div>
  );
}

type Import = NonNullable<StyleSpecification["imports"]>[number];

/**
 * Style settings: where fonts and icons come from, and the basemap(s) the map imports. Changing a
 * basemap keeps its options; removing it leaves only this map's own layers.
 */
function StyleSettings({ style }: { style: StyleSpecification }) {
  const edit = useStyleEdit();
  const imports = style.imports ?? [];
  const glyphs = typeof style.glyphs === "string" ? style.glyphs : "";
  const sprite = typeof style.sprite === "string" ? style.sprite : "";
  const setAddress = (key: "glyphs" | "sprite", value: string) => {
    const problem = key === "glyphs" ? glyphsProblem(value) : spriteProblem(value);
    if (problem) return toast.error(problem);
    edit(key, (s) => {
      const r = s as unknown as Root;
      if (value.trim()) r[key] = value.trim();
      else delete r[key];
    });
  };
  const setImports = (next: (list: Import[]) => Import[]) =>
    edit("imports", (s) => {
      const list = next(clone(s.imports ?? []));
      if (list.length) s.imports = list;
      else delete s.imports;
    });
  const free = IMPORTABLE_BASEMAPS.find((b) => !imports.some((i) => i.url === b.url));

  return (
    <GlobalSection
      icon={<FileCog className="size-4" />}
      title="Style"
      on
      summary={
        imports.length ? `${imports.length} basemap${imports.length === 1 ? "" : "s"}` : "Classic"
      }
    >
      <ControlRow label="Fonts" stacked hint="Where label fonts load from">
        <TextControl
          label="Fonts address"
          value={glyphs}
          onChange={(v) => setAddress("glyphs", v)}
        />
      </ControlRow>
      {!glyphs && (
        <button
          type="button"
          onClick={() => setAddress("glyphs", MAPBOX_GLYPHS)}
          className="text-primary text-[11px] font-semibold hover:underline"
        >
          Use Mapbox fonts
        </button>
      )}
      <ControlRow label="Icons (sprite)" stacked hint="Where icon images load from">
        <TextControl
          label="Sprite address"
          value={sprite}
          onChange={(v) => setAddress("sprite", v)}
        />
      </ControlRow>
      <h4 className="pt-1 text-[11px] font-bold tracking-wide uppercase">Basemaps</h4>
      {imports.length === 0 && (
        <p className="text-muted-foreground text-[11px] leading-snug">
          None: this map draws only its own layers.
        </p>
      )}
      {imports.map((imp, i) => (
        <div key={`${imp.id}-${i}`} className="space-y-1.5 rounded-md border p-2">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[11px] font-semibold">{imp.id}</span>
            <button
              type="button"
              onClick={() => setImports((list) => list.filter((_, j) => j !== i))}
              className="text-destructive text-[11px] font-semibold hover:underline"
            >
              Remove
            </button>
          </div>
          <EnumControl
            label="Basemap style"
            value={imp.url}
            values={[...new Set([imp.url, ...IMPORTABLE_BASEMAPS.map((b) => b.url)])]}
            names={Object.fromEntries(IMPORTABLE_BASEMAPS.map((b) => [b.url, b.name]))}
            onChange={(url) =>
              setImports((list) => list.map((x, j) => (j === i ? { ...x, url } : x)))
            }
          />
        </div>
      ))}
      {free && (
        <button
          type="button"
          onClick={() =>
            setImports((list) => [
              ...list,
              {
                id: list.some((x) => x.id === "basemap") ? `basemap-${list.length + 1}` : "basemap",
                url: free.url,
              },
            ])
          }
          className="text-primary text-[11px] font-semibold hover:underline"
        >
          + Import {free.name}
        </button>
      )}
    </GlobalSection>
  );
}
