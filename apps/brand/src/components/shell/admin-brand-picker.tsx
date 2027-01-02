"use client";

import { Check, ChevronsUpDown, Search } from "lucide-react";
import { useMemo, useState } from "react";

import { cn } from "@wadzzo/ui/lib/cn";
import { Avatar } from "@wadzzo/ui/patterns/person";
import { Button } from "@wadzzo/ui/poster/button";
import { Popover, PopoverContent, PopoverTrigger } from "@wadzzo/ui/poster/popover";

import { pickLabel, pickOf, useAdminBrands, type PickableBrand } from "~/store/admin-brands";

/**
 * Bottom of the Admin menu: which brands the admin is working on, one, several or all. The map,
 * pin management, embeds and the assistant follow it. Ticks apply when the list closes, so the
 * map loads once and not on every tick.
 */
export function AdminBrandPicker({
  collapsed = false,
  modal = false,
}: {
  collapsed?: boolean;
  /** Inside the phone menu (itself a dialog), so the list can scroll. */
  modal?: boolean;
}) {
  const { all, picked, setPick, loading } = useAdminBrands();
  const [open, setOpen] = useState(false);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const brands = useMemo(() => all ?? [], [all]);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? brands.filter((b) => b.name.toLowerCase().includes(s)) : brands;
  }, [brands, q]);

  if (loading)
    return (
      <div
        className={cn(
          "bg-side-ink/15 animate-pulse",
          collapsed ? "size-11 rounded-full" : "h-12 min-w-0 flex-1 rounded-xl",
        )}
      />
    );
  if (!brands.length) return null;

  const change = (next: boolean) => {
    if (next) setTicked(new Set(picked.map((b) => b.id)));
    // Nothing ticked: keep what was chosen.
    else if (ticked.size) setPick(pickOf(brands, ticked));
    setQ("");
    setOpen(next);
  };
  const only = (id: string) => {
    setPick([id]);
    setQ("");
    setOpen(false);
  };
  const toggle = (id: string) =>
    setTicked((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  // With a search, "all" is the brands it found.
  const allTicked = list.length > 0 && list.every((b) => ticked.has(b.id));
  const toggleAll = () =>
    setTicked((s) => {
      const n = new Set(s);
      for (const b of list)
        if (allTicked) n.delete(b.id);
        else n.add(b.id);
      return n;
    });

  const label = pickLabel(
    picked.map((b) => b.name),
    brands.length,
  );

  return (
    <Popover open={open} onOpenChange={change} modal={modal}>
      <PopoverTrigger asChild>
        {collapsed ? (
          <button
            type="button"
            title={`Working on ${label}`}
            aria-label={`Working on ${label}. Choose brands`}
            className="bg-side-ink text-side relative flex size-11 items-center justify-center rounded-full transition-transform duration-200 hover:scale-110"
          >
            <Face brand={picked[0]!} />
            {picked.length > 1 && (
              <span className="bg-side-mint text-side-ink absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[10px] font-bold">
                {picked.length}
              </span>
            )}
          </button>
        ) : (
          <button
            type="button"
            aria-label={`Working on ${label}. Choose brands`}
            className="border-side-ink/30 hover:border-side-ink/60 flex h-12 min-w-0 flex-1 items-center gap-1 rounded-xl border-2 px-2.5 text-left transition-colors"
          >
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block text-[10px] font-semibold opacity-75">Working on</span>
              <span className="block truncate text-sm font-bold">{label}</span>
            </span>
            <ChevronsUpDown className="size-4 shrink-0 opacity-75" />
          </button>
        )}
      </PopoverTrigger>
      <PopoverContent
        side={collapsed ? "right" : "top"}
        align={collapsed ? "end" : "start"}
        className="flex w-[min(19rem,calc(100vw-2rem))] flex-col p-0"
      >
        <div className="relative border-b">
          <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search brands"
            aria-label="Search brands"
            className="placeholder:text-muted-foreground h-10 w-full bg-transparent pr-3 pl-9 text-sm outline-none"
          />
        </div>
        {list.length > 1 && (
          <div className="border-b p-1">
            <Row
              ticked={allTicked}
              onClick={toggleAll}
              label={q.trim() ? `Select these ${list.length}` : `Select all ${list.length}`}
              strong
            />
          </div>
        )}
        <ul className="max-h-[min(18rem,45dvh)] overflow-y-auto overscroll-contain p-1">
          {list.length === 0 && (
            <li className="text-muted-foreground px-3 py-6 text-center text-sm">No brands match</li>
          )}
          {list.map((b) => (
            <li key={b.id} className="flex items-center gap-1">
              <Row
                ticked={ticked.has(b.id)}
                onClick={() => toggle(b.id)}
                label={b.name}
                brand={{ id: b.id, name: b.name, profileUrl: b.profileUrl ?? null }}
              />
              <button
                type="button"
                onClick={() => only(b.id)}
                aria-label={`Only ${b.name}`}
                className="text-muted-foreground hover:bg-muted hover:text-foreground shrink-0 rounded-md px-2 py-1.5 text-xs font-medium"
              >
                Only
              </button>
            </li>
          ))}
        </ul>
        <div className="flex items-center justify-between gap-2 border-t p-2">
          <span className="text-muted-foreground px-1 text-xs">
            {ticked.size ? `${ticked.size} selected` : "Choose at least one"}
          </span>
          <Button size="sm" disabled={!ticked.size} onClick={() => change(false)}>
            Done
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** A tick box row (`role=checkbox`). */
function Row({
  ticked,
  onClick,
  label,
  brand,
  strong,
}: {
  ticked: boolean;
  onClick: () => void;
  label: string;
  brand?: PickableBrand;
  strong?: boolean;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={ticked}
      onClick={onClick}
      className="hover:bg-muted flex min-w-0 flex-1 items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-sm"
    >
      <span
        aria-hidden
        className={cn(
          "flex size-4 shrink-0 items-center justify-center rounded border-2",
          ticked ? "border-primary bg-primary text-primary-foreground" : "border-foreground/30",
        )}
      >
        {ticked && <Check className="size-3" strokeWidth={4} />}
      </span>
      {brand && <Avatar src={brand.profileUrl} name={brand.name} className="size-6 text-[10px]" />}
      <span className={cn("min-w-0 flex-1 truncate", strong && "font-semibold")}>{label}</span>
    </button>
  );
}

const Face = ({ brand }: { brand: PickableBrand }) => (
  <Avatar
    src={brand.profileUrl}
    name={brand.name}
    className="bg-side-mint text-side-ink size-7 text-[10px]"
  />
);
