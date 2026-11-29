"use client";

import { AlertCircle, Copy, Download, FileUp } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";

import {
  buildStyle,
  cleanImportedStyle,
  isReservedId,
  parseErrorLine,
  pathLine,
  validateStyle,
  type StyleSpecification,
} from "@wadzzo/map-style";
import { cn } from "@wadzzo/ui/lib/cn";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@wadzzo/ui/poster/dialog";

import { useEditor } from "./state/editor-store";

/** Pixel height of one line in the editor (the gutter and the text must agree). */
const LINE = 18;

type Problem = { line: number; message: string; path?: string };

/** What's wrong with the text as a style: a syntax error, structure, or style-spec errors. */
function check(text: string): { problems: Problem[]; style: StyleSpecification | null } {
  const syntax = parseErrorLine(text);
  if (syntax !== null)
    return { problems: [{ line: syntax, message: "Not valid JSON here" }], style: null };
  const style = JSON.parse(text) as StyleSpecification;
  if (!style || typeof style !== "object" || Array.isArray(style))
    return { problems: [{ line: 1, message: "A style is a JSON object" }], style: null };
  const structure: Problem[] = [];
  if (!Array.isArray(style.layers)) structure.push({ line: 1, message: 'Needs a "layers" list' });
  if (!style.sources || typeof style.sources !== "object")
    structure.push({ line: 1, message: 'Needs a "sources" object' });
  if (structure.length) return { problems: structure, style: null };
  for (const [i, l] of style.layers.entries())
    if (typeof l?.id === "string" && isReservedId(l.id))
      structure.push({
        line: pathLine(text, `layers[${i}]`),
        message: `"${l.id}" is reserved for drawings: edit those with the drawing tools`,
      });
  for (const id of Object.keys(style.sources))
    if (isReservedId(id))
      structure.push({ line: pathLine(text, `sources.${id}`), message: `"${id}" is reserved` });
  if (structure.length) return { problems: structure, style: null };
  const spec = validateStyle(style).map((e) => ({
    line: pathLine(text, e.path),
    message: e.path ? `${e.path}: ${e.message}` : e.message,
    path: e.path,
  }));
  return { problems: spec, style };
}

/**
 * The whole style as JSON (Studio's code view of a style): edit it with errors marked on their
 * lines, load a style file into this map, or copy / download what viewers load.
 */
export function StyleJsonDialog({
  open,
  onOpenChange,
  name,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  name: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[88vh] flex-col sm:max-w-4xl">
        {open && <JsonEditor name={name} onDone={() => onOpenChange(false)} />}
      </DialogContent>
    </Dialog>
  );
}

function JsonEditor({ name, onDone }: { name: string; onDone: () => void }) {
  const theme = useEditor((s) => s.theme);
  const own = useEditor((s) => s.doc?.styles[s.theme]);
  const original = useMemo(() => JSON.stringify(own ?? {}, null, 2), [own]);
  const [text, setText] = useState(original);
  const [checked, setChecked] = useState(() => check(original));
  const area = useRef<HTMLTextAreaElement>(null);
  const gutter = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const dirty = text !== original;

  // Checked shortly after typing stops (style-spec checks take a moment on big styles).
  useEffect(() => {
    const t = setTimeout(() => setChecked(check(text)), 300);
    return () => clearTimeout(t);
  }, [text]);

  const lines = text.split("\n").length;
  const marked = useMemo(() => {
    const m = new Map<number, string>();
    for (const p of checked.problems) if (!m.has(p.line)) m.set(p.line, p.message);
    return m;
  }, [checked]);

  const goTo = (line: number) => {
    const el = area.current;
    if (!el) return;
    const start =
      text
        .split("\n")
        .slice(0, line - 1)
        .join("\n").length + (line > 1 ? 1 : 0);
    el.focus();
    el.setSelectionRange(start, start);
    el.scrollTop = Math.max(0, (line - 4) * LINE);
  };

  const apply = () => {
    const { style } = check(text);
    if (!style) return toast.error("Fix the marked problem first");
    const clean = cleanImportedStyle(style);
    useEditor.getState().apply((d) => {
      d.styles[theme] = clean;
    });
    const n = validateStyle(clean).length;
    toast.success(
      n
        ? `Applied to the ${theme} map with ${n} error${n === 1 ? "" : "s"}: publishing waits until they're fixed`
        : `Applied to the ${theme} map`,
    );
    onDone();
  };

  const viewerJson = () => {
    const doc = useEditor.getState().doc;
    return doc ? JSON.stringify(buildStyle(doc, theme), null, 2) : "";
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(viewerJson());
      toast.success("Style JSON copied (as viewers load it, drawings included)");
    } catch {
      toast.error("Couldn't copy: the browser blocked it");
    }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([viewerJson()], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${name.replace(/[^\w-]+/g, "-").toLowerCase() || "map"}-${theme}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const load = async (f: File) => {
    try {
      const parsed = JSON.parse(await f.text()) as unknown;
      setText(JSON.stringify(cleanImportedStyle(parsed as StyleSpecification), null, 2));
      toast.success(`Loaded ${f.name}: check it, then Apply`);
    } catch {
      toast.error("That file isn't valid JSON");
    }
  };

  const kb = Math.ceil(new Blob([text]).size / 1024);
  const BTN =
    "hover:bg-foreground/5 flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-semibold";

  return (
    <>
      <DialogHeader>
        <DialogTitle>Style JSON</DialogTitle>
        <DialogDescription>
          The {theme} map ({kb} KB), without your drawings. Edit it and Apply, or load a style file
          into this map. Switch Light / Dark in the top bar for the other one.
        </DialogDescription>
      </DialogHeader>
      <div className="bg-surface-2 relative flex min-h-0 flex-1 overflow-hidden rounded-md font-mono text-[11px]">
        <div
          ref={gutter}
          aria-hidden
          className="text-muted-foreground shrink-0 overflow-hidden border-r py-2 text-right select-none"
        >
          {Array.from({ length: lines }, (_, i) => (
            <div
              key={i}
              title={marked.get(i + 1)}
              style={{ height: LINE, lineHeight: `${LINE}px` }}
              className={cn(
                "flex items-center justify-end gap-1 px-2",
                marked.has(i + 1) && "bg-red-500/15 text-red-500",
              )}
            >
              {marked.has(i + 1) && <span className="size-1.5 rounded-full bg-red-500" />}
              {i + 1}
            </div>
          ))}
        </div>
        <textarea
          ref={area}
          aria-label="Style JSON"
          spellCheck={false}
          wrap="off"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onScroll={(e) => {
            if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop;
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) apply();
          }}
          style={{ lineHeight: `${LINE}px` }}
          className="min-w-0 flex-1 resize-none bg-transparent px-3 py-2 focus:outline-none"
        />
      </div>
      {checked.problems.length > 0 && (
        <ul
          aria-label="Problems"
          className="max-h-28 shrink-0 space-y-0.5 overflow-y-auto rounded-md border border-red-500/30 p-1.5"
        >
          {checked.problems.slice(0, 100).map((p, i) => (
            <li key={i}>
              <button
                type="button"
                onClick={() => goTo(p.line)}
                className="hover:bg-foreground/5 flex w-full items-start gap-1.5 rounded px-1.5 py-0.5 text-left text-[11px]"
              >
                <AlertCircle className="mt-0.5 size-3 shrink-0 text-red-500" />
                <span className="text-muted-foreground shrink-0 font-mono">L{p.line}</span>
                <span className="min-w-0 break-words">{p.message}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <span className="text-muted-foreground mr-auto text-[11px]">
          {checked.problems.length
            ? `${checked.problems.length} problem${checked.problems.length === 1 ? "" : "s"}`
            : "No problems"}{" "}
          · ⌘↵ applies
        </span>
        <button type="button" onClick={() => file.current?.click()} className={BTN}>
          <FileUp className="size-3.5" /> Load file
        </button>
        <input
          ref={file}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void load(f);
          }}
        />
        <button type="button" onClick={copy} className={BTN}>
          <Copy className="size-3.5" /> Copy
        </button>
        <button type="button" onClick={download} className={BTN}>
          <Download className="size-3.5" /> Download
        </button>
        <button
          type="button"
          disabled={!dirty}
          onClick={() => setText(original)}
          className="hover:bg-foreground/5 rounded-md px-3 py-1.5 text-xs disabled:opacity-40"
        >
          Revert
        </button>
        <button
          type="button"
          disabled={!dirty || !checked.style}
          onClick={apply}
          className="bg-primary text-primary-foreground rounded-md px-4 py-1.5 text-xs font-semibold disabled:opacity-40"
        >
          Apply
        </button>
      </div>
    </>
  );
}
