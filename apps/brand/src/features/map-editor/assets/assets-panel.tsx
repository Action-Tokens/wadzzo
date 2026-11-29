"use client";

import { ChevronDown, ImageIcon, Search, Type } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import toast from "react-hot-toast";

import { fontsInStyle, imagesInStyle, MAPBOX_FONTS, replaceFont } from "@wadzzo/map-style";
import { cn } from "@wadzzo/ui/lib/cn";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@wadzzo/ui/poster/dropdown-menu";

import { env } from "~/env";

import { useEditorMap } from "../map-canvas";
import { useStyleEdit } from "../simple/use-style-edit";
import { useEditor } from "../state/editor-store";
import { ThemeScope } from "../ui/theme-scope";

type SpriteIndex = Record<
  string,
  { x: number; y: number; width: number; height: number; pixelRatio: number }
>;

/** mapbox://sprites/mapbox/light-v11 → the Styles API sprite URL (at 2x), without extension. */
function spriteBase(sprite: unknown): string | null {
  if (typeof sprite !== "string") return null;
  const m = /^mapbox:\/\/sprites\/([^/]+)\/([^/?]+)/.exec(sprite);
  if (m) return `https://api.mapbox.com/styles/v1/${m[1]}/${m[2]}/sprite@2x`;
  return sprite.startsWith("https://") ? `${sprite}@2x` : null;
}

const withToken = (url: string) =>
  url.includes("api.mapbox.com") ? `${url}?access_token=${env.NEXT_PUBLIC_MAPBOX_API}` : url;

/** The style's sprite sheet: its index and image, for previews. */
function useSprite(sprite: unknown) {
  const base = spriteBase(sprite);
  const [index, setIndex] = useState<{ base: string; icons: SpriteIndex } | null>(null);
  useEffect(() => {
    if (!base) return;
    let live = true;
    fetch(withToken(`${base}.json`))
      .then((r) => (r.ok ? (r.json() as Promise<SpriteIndex>) : null))
      .then((icons) => live && icons && setIndex({ base, icons }))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [base]);
  return index?.base === base && index
    ? { icons: index.icons, png: withToken(`${index.base}.png`) }
    : null;
}

function IconPreview({
  name,
  sprite,
}: {
  name: string;
  sprite: { icons: SpriteIndex; png: string } | null;
}) {
  const icon = sprite?.icons[name];
  if (!icon || !sprite)
    return <ImageIcon className="text-muted-foreground size-5 opacity-50" aria-hidden />;
  // Fit in 28 px: the icon's size on the sheet, scaled down from the sheet's pixel ratio.
  const scale = Math.min(1 / icon.pixelRatio, 28 / Math.max(icon.width, icon.height));
  return (
    <span
      aria-hidden
      className="relative block overflow-hidden"
      style={{ width: icon.width * scale, height: icon.height * scale }}
    >
      <span
        className="absolute top-0 left-0 block origin-top-left"
        style={{
          width: icon.width,
          height: icon.height,
          backgroundImage: `url(${sprite.png})`,
          backgroundPosition: `-${icon.x}px -${icon.y}px`,
          transform: `scale(${scale})`,
        }}
      />
    </span>
  );
}

function Section({
  icon,
  title,
  count,
  children,
}: {
  icon: ReactNode;
  title: string;
  count: number;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(true);
  return (
    <section className="border-b">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex h-11 w-full items-center gap-2 px-3 text-left"
      >
        <ChevronDown className={cn("size-3.5 transition-transform", !open && "-rotate-90")} />
        <span className="text-muted-foreground">{icon}</span>
        <span className="flex-1 text-[13px] font-semibold">{title}</span>
        <span className="text-muted-foreground text-[11px]">{count}</span>
      </button>
      {open && <div className="pb-3">{children}</div>}
    </section>
  );
}

/**
 * Fonts and images (Studio's Fonts and Images): the font stacks this map's labels use, with a
 * swap for another Mapbox font across every label; and the icons in its sprite, with the layers
 * that use each. A click on a layer name opens it.
 */
export function AssetsPanel() {
  const style = useEditor((s) => s.doc?.styles[s.theme]);
  const select = useEditor((s) => s.select);
  const edit = useStyleEdit();
  const map = useEditorMap();
  const sprite = useSprite(style?.sprite);
  const [find, setFind] = useState("");
  const fonts = useMemo(() => (style ? fontsInStyle(style) : []), [style]);
  const used = useMemo(() => (style ? imagesInStyle(style) : new Map<string, string[]>()), [style]);
  if (!style) return null;

  // Every image the style has: the sprite's, or (for imported basemaps) what the map loaded.
  const names = sprite
    ? Object.keys(sprite.icons)
    : [
        ...new Set([
          ...(map?.listImages().filter((n): n is string => typeof n === "string") ?? []),
          ...used.keys(),
        ]),
      ];
  const q = find.trim().toLowerCase();
  const images = names
    .filter((n) => !q || n.toLowerCase().includes(q))
    .sort((a, b) => (used.get(b)?.length ?? 0) - (used.get(a)?.length ?? 0) || a.localeCompare(b));

  const swap = (from: string[], to: string[]) =>
    edit(`font:${from.join(",")}`, (s) => {
      const n = replaceFont(s, from, to);
      if (n) toast.success(`${to[0]} on ${n} layer${n === 1 ? "" : "s"}`);
    });

  const LayerLinks = ({ ids }: { ids: string[] }) => (
    <span className="text-muted-foreground block truncate text-[11px]">
      {ids.slice(0, 3).map((id, i) => (
        <span key={id}>
          {i > 0 && ", "}
          <button
            type="button"
            onClick={() => select({ kind: "layer", id })}
            className="hover:text-foreground font-mono hover:underline"
          >
            {id}
          </button>
        </span>
      ))}
      {ids.length > 3 && ` +${ids.length - 3}`}
    </span>
  );

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <ThemeScope />
      <Section icon={<Type className="size-4" />} title="Fonts" count={fonts.length}>
        {fonts.length === 0 ? (
          <p className="text-muted-foreground px-3 text-xs">
            {style.imports?.length
              ? "The basemap's labels use its own fonts (set under Imports › Basemap)."
              : "No label layers."}
          </p>
        ) : (
          <ul>
            {fonts.map((f) => (
              <li key={f.stack.join(",")} className="flex items-center gap-2 px-3 py-1.5">
                <span className="min-w-0 flex-1">
                  <span
                    className="block truncate text-[13px] font-semibold"
                    title={f.stack.join(", ")}
                  >
                    {f.stack[0]}
                  </span>
                  <LayerLinks ids={f.layers} />
                </span>
                <DropdownMenu>
                  <DropdownMenuTrigger
                    aria-label={`Replace ${f.stack[0]}`}
                    className="hover:bg-foreground/5 shrink-0 rounded-md border px-2 py-1 text-[11px] font-semibold"
                  >
                    Replace
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="max-h-72 overflow-y-auto">
                    {MAPBOX_FONTS.filter((s) => s.join(",") !== f.stack.join(",")).map((s) => (
                      <DropdownMenuItem key={s.join(",")} onSelect={() => swap(f.stack, s)}>
                        {s[0]}
                      </DropdownMenuItem>
                    ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>
            ))}
          </ul>
        )}
        <p className="text-muted-foreground px-3 pt-1 text-[11px] leading-snug">
          Labels use Mapbox&apos;s hosted fonts. Uploading your own fonts isn&apos;t supported yet.
        </p>
      </Section>
      <Section icon={<ImageIcon className="size-4" />} title="Images" count={names.length}>
        <label className="bg-surface-2 mx-3 mb-2 flex h-8 items-center gap-1.5 rounded-md px-2">
          <Search className="text-muted-foreground size-3.5" />
          <input
            aria-label="Find an image"
            placeholder="Find an image"
            value={find}
            onChange={(e) => setFind(e.target.value)}
            className="min-w-0 flex-1 bg-transparent text-xs outline-none"
          />
        </label>
        <ul className="max-h-[28rem] overflow-y-auto">
          {images.slice(0, 300).map((n) => (
            <li key={n} className="flex items-center gap-2.5 px-3 py-1">
              <span className="bg-surface-2 grid size-9 shrink-0 place-items-center overflow-hidden rounded-md">
                <IconPreview name={n} sprite={sprite} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-mono text-xs">{n}</span>
                {used.get(n) ? (
                  <LayerLinks ids={used.get(n)!} />
                ) : (
                  <span className="text-muted-foreground block text-[11px]">Not used by name</span>
                )}
              </span>
            </li>
          ))}
        </ul>
        {images.length > 300 && (
          <p className="text-muted-foreground px-3 pt-1 text-[11px]">
            Showing 300 of {images.length}; search to narrow.
          </p>
        )}
      </Section>
    </div>
  );
}
