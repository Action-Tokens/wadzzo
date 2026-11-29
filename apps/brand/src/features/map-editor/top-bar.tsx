"use client";

import { formatDistanceToNowStrict } from "date-fns";
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Braces,
  Columns2,
  History,
  Keyboard,
  LogOut,
  Map as MapIcon,
  Menu,
  Moon,
  MoreVertical,
  Redo2,
  Settings,
  Sparkles,
  Sun,
  Undo2,
  Upload,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import toast from "react-hot-toast";

import { cn } from "@wadzzo/ui/lib/cn";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@wadzzo/ui/poster/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@wadzzo/ui/poster/popover";

import { api } from "~/utils/api";

import type { EditorMap } from "./editor";
import { isDirty, useEditor, type SaveState } from "./state/editor-store";

/** "Saved 2m ago", "Saving…", "Couldn't save": moves on by itself. */
function SaveStatus() {
  const saveState = useEditor((s) => s.saveState);
  const savedAt = useEditor((s) => s.savedAt);
  const dirty = useEditor(isDirty);
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 5000);
    return () => clearInterval(t);
  }, []);
  const label: Record<SaveState, string> = {
    idle: dirty ? "Unsaved changes" : "All changes saved",
    saving: "Saving…",
    saved: dirty
      ? "Unsaved changes"
      : `Saved${savedAt ? ` ${formatDistanceToNowStrict(savedAt)} ago` : ""}`,
    error: "Couldn't save",
    conflict: "Saved elsewhere",
    offline: "Offline, will retry",
  };
  return (
    <span
      aria-live="polite"
      className={cn(
        "truncate text-[11px] whitespace-nowrap",
        saveState === "error" || saveState === "conflict" ? "text-red-400" : "text-zinc-400",
      )}
    >
      {label[saveState]}
    </span>
  );
}

/** A text button in the dark bar (Help, History, Settings…). */
function BarButton({
  children,
  onClick,
  active,
  disabled,
  title,
  className,
}: {
  children: ReactNode;
  onClick?: () => void;
  active?: boolean;
  disabled?: boolean;
  title?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-pressed={active}
      className={cn(
        "flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium whitespace-nowrap text-zinc-100 transition",
        "hover:bg-white/10 disabled:pointer-events-none disabled:opacity-40",
        active && "bg-white/15",
        className,
      )}
    >
      {children}
    </button>
  );
}

const ICON_BUTTON =
  "grid size-8 place-items-center rounded-md text-zinc-100 transition hover:bg-white/10 disabled:pointer-events-none disabled:opacity-35";

/** Light / Dark: which of the map's two styles is being edited. */
function ThemeSwitch() {
  const theme = useEditor((s) => s.theme);
  const setTheme = useEditor((s) => s.setTheme);
  return (
    <div
      role="radiogroup"
      aria-label="Edit the light or dark map"
      data-tour="theme"
      className="flex rounded-md bg-white/10 p-0.5"
    >
      {(["light", "dark"] as const).map((t) => (
        <button
          key={t}
          type="button"
          role="radio"
          aria-checked={theme === t}
          onClick={() => setTheme(t)}
          className={cn(
            "flex h-7 items-center gap-1 rounded px-2 text-xs font-medium transition",
            theme === t ? "bg-white text-zinc-900" : "text-zinc-300 hover:text-white",
          )}
        >
          {t === "light" ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
          {t === "light" ? "Light" : "Dark"}
        </button>
      ))}
    </div>
  );
}

/** Style errors that block publishing; a click goes to the layer. */
function ErrorsButton({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const errors = useEditor((s) => s.errors);
  if (!errors.length) return null;
  const select = (path: string, theme: "light" | "dark") => {
    const m = /^layers\[(\d+)\]/.exec(path);
    const s = useEditor.getState();
    const id = m ? s.doc?.styles[theme].layers[Number(m[1])]?.id : undefined;
    s.setTheme(theme);
    if (id) s.select({ kind: "layer", id });
    onOpenChange(false);
  };
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger className="flex h-8 items-center gap-1 rounded-md px-2 text-[13px] font-semibold text-red-400 hover:bg-white/10">
        <AlertTriangle className="size-4" />
        {errors.length} error{errors.length === 1 ? "" : "s"}
      </PopoverTrigger>
      <PopoverContent align="end" className="max-h-80 w-[28rem] overflow-y-auto p-2">
        <p className="text-foreground px-2 pb-2 text-sm font-semibold">
          Fix these before publishing
        </p>
        <ul className="space-y-1">
          {errors.map((e, i) => (
            <li key={i}>
              <button
                type="button"
                onClick={() => select(e.path, e.theme)}
                className="hover:bg-foreground/5 w-full rounded-lg px-2 py-1.5 text-left text-xs"
              >
                <span className="text-muted-foreground font-mono">
                  {e.theme} · {e.path || "style"}
                </span>
                <span className="text-foreground block">{e.message}</span>
              </button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

/**
 * The editor's top bar, laid out like Mapbox Studio's: menu, "Maps › name", the map's menu and
 * save state on the left; Light / Dark, Help, History, Settings, Preview and Publish on the right.
 */
export function TopBar({
  map,
  compact,
  compare,
  errorsOpen,
  onErrorsOpen,
  onCompare,
  onExit,
  onPublish,
  onVersions,
  onSettings,
  onHelp,
  onStyleJson,
  aiOpen,
  onAskAi,
}: {
  map: EditorMap;
  compact: boolean;
  compare: boolean;
  errorsOpen: boolean;
  onErrorsOpen: (open: boolean) => void;
  onCompare: () => void;
  onExit: () => void;
  onPublish: (setLive: boolean) => void;
  onVersions: () => void;
  onSettings: () => void;
  onHelp: () => void;
  onStyleJson: () => void;
  aiOpen: boolean;
  onAskAi: () => void;
}) {
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const { undo, redo } = useEditor.getState();
  const utils = api.useUtils();
  const setLive = api.maps.custom.setLive.useMutation({
    onSuccess: async () => {
      toast.success("This is now the live map");
      await utils.maps.custom.get.invalidate({ id: map.id });
      await utils.maps.custom.list.invalidate();
    },
    onError: (e) => toast.error(e.message),
  });
  const status = map.isLive
    ? "Live"
    : map.published
      ? `Published v${map.publishedVersion}`
      : "Draft";

  return (
    <header className="flex h-12 shrink-0 items-center gap-1 border-b border-zinc-800 bg-zinc-900 px-2 text-zinc-100">
      <DropdownMenu>
        <DropdownMenuTrigger className={ICON_BUTTON} aria-label="Editor menu">
          <Menu className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-56">
          <DropdownMenuItem onSelect={onExit}>
            <MapIcon /> All maps
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onSettings}>
            <Settings /> Map settings
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onVersions}>
            <History /> Version history
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onStyleJson}>
            <Braces /> Style JSON
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onHelp}>
            <Keyboard /> Keyboard shortcuts
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={onExit}>
            <LogOut /> Exit the editor
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <nav
        aria-label="Breadcrumb"
        className="flex min-w-0 items-center gap-1 text-[13px] font-semibold"
      >
        {!compact && (
          <>
            <button type="button" onClick={onExit} className="rounded px-1 hover:underline">
              Maps
            </button>
            <ChevronRight className="size-3.5 shrink-0 text-zinc-500" />
          </>
        )}
        <span className="max-w-56 truncate" title={map.name}>
          {map.name}
        </span>
      </nav>
      <DropdownMenu>
        <DropdownMenuTrigger className={cn(ICON_BUTTON, "size-7")} aria-label="Map menu">
          <MoreVertical className="size-4" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onSelect={onSettings}>
            <Settings /> Rename and settings
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onVersions}>
            <History /> Version history
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onStyleJson}>
            <Braces /> Style JSON
          </DropdownMenuItem>
          <DropdownMenuItem disabled={!map.published} onSelect={onCompare}>
            <Columns2 /> Compare with published
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <div className="ml-1 hidden min-w-0 flex-col leading-tight sm:flex">
        <span
          className={cn(
            "text-[11px] font-semibold",
            map.isLive ? "text-emerald-400" : "text-zinc-300",
          )}
        >
          {status}
        </span>
        <SaveStatus />
      </div>

      {!compact && (
        <div className="ml-2 flex">
          <button
            type="button"
            className={ICON_BUTTON}
            disabled={!canUndo}
            onClick={undo}
            title="Undo (⌘Z)"
            aria-label="Undo"
          >
            <Undo2 className="size-4" />
          </button>
          <button
            type="button"
            className={ICON_BUTTON}
            disabled={!canRedo}
            onClick={redo}
            title="Redo (⌘⇧Z)"
            aria-label="Redo"
          >
            <Redo2 className="size-4" />
          </button>
        </div>
      )}

      <div className="flex-1" />

      <ErrorsButton open={errorsOpen} onOpenChange={onErrorsOpen} />
      <ThemeSwitch />
      {!compact && (
        <>
          <button
            type="button"
            onClick={onAskAi}
            aria-pressed={aiOpen}
            data-tour="ai"
            title="Describe a change; the AI proposes edits"
            className="ai-button mx-1.5 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-400"
          >
            <span className="ai-button-face">
              <Sparkles aria-hidden className="ai-button-spark size-4" />
              <span className="ai-button-text whitespace-nowrap">Ask AI</span>
            </span>
          </button>
          <BarButton onClick={onHelp}>Help</BarButton>
          <BarButton onClick={onVersions}>History</BarButton>
          <BarButton onClick={onSettings}>Settings</BarButton>
          <BarButton
            onClick={onCompare}
            active={compare}
            disabled={!map.published}
            title={
              map.published
                ? "Compare the draft with the published map"
                : "Publish first to compare"
            }
          >
            <Columns2 className="size-4" /> Preview
          </BarButton>
        </>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger
          data-tour="publish"
          className="bg-primary text-primary-foreground ml-1 flex h-8 items-center gap-1.5 rounded-md px-3 text-[13px] font-semibold hover:opacity-90"
        >
          <Upload className="size-4" /> Publish <ChevronDown className="size-3.5" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => onPublish(false)}>Publish</DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onPublish(true)}>
            Publish &amp; set live
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={!map.published || map.isLive || setLive.isPending}
            onSelect={() => setLive.mutate({ id: map.id })}
          >
            Set live
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={onVersions}>
            <History /> Version history
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
}
