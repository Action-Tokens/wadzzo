"use client";

import { ArrowLeft, CornerDownLeft, MessageCircleQuestion, Trash2, Upload } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import type { CardField } from "@wadzzo/agent-contract";
import { cn } from "@wadzzo/ui/lib/cn";
import { Button } from "@wadzzo/ui/poster/button";

import type { GuidedProposal } from "../waiting-question";
import { ENDPOINT_ACCEPT } from "~/ui/upload/accept";
import { Dropzone } from "~/ui/upload/dropzone";
import { MultiDropzone } from "~/ui/upload/multi-dropzone";

import {
  ActionFields,
  ATTACHMENT_ACCEPT,
  choiceLabel,
  mediaEndpoint,
  mediaTypeOf,
} from "./action-fields";
import { cardValues, guidedQuestions, hintText, questionText, readAnswer } from "./guided";
import { canSkipRest, useGuided } from "./guided-store";

/**
 * The question the chat asks now about a portal change, in place of the typing box
 * (docs/assistant, "Guided questions"): its help line, one answer box, Back, Skip.
 */
export function GuidedDock({
  proposal,
  onCancel,
  onAskInstead,
}: {
  proposal: GuidedProposal;
  onCancel: () => void;
  onAskInstead: () => void;
}) {
  const { block } = proposal;
  const action = block.action as Extract<typeof block.action, { type: "run_action" }>;
  const fields = useMemo(() => action.fields ?? [], [action.fields]);
  const actionId = block.actionId;
  const state = useGuided((s) => s.byAction[actionId]);
  const start = useGuided((s) => s.start);
  const step = useGuided((s) => s.step);

  useEffect(() => {
    start(
      actionId,
      guidedQuestions(fields, cardValues(action.input)).map((f) => f.key),
    );
  }, [actionId, action.input, fields, start]);

  const key = state?.keys[state.at];
  const field = fields.find((f) => f.key === key);
  if (!state || state.done || !field) return null;

  const values = { ...cardValues(action.input), ...state.answers };
  return (
    <div className="space-y-2">
      <Question
        // A new question starts with an empty answer box.
        key={`${actionId}:${field.key}:${state.at}`}
        field={field}
        values={values}
        number={state.at + 1}
        total={state.keys.length}
        onAnswer={(value) => step(actionId, { type: "answer", value })}
      />
      <div className="flex flex-wrap items-center gap-1.5">
        {(state.at > 0 || state.editing) && (
          <Button size="sm" variant="ghost" onClick={() => step(actionId, { type: "back" })}>
            <ArrowLeft /> Back
          </Button>
        )}
        {!field.required && (
          <Button size="sm" variant="outline" onClick={() => step(actionId, { type: "skip" })}>
            Skip
          </Button>
        )}
        {canSkipRest(state, fields) && (
          <Button size="sm" variant="outline" onClick={() => step(actionId, { type: "skipRest" })}>
            Skip the rest
          </Button>
        )}
        <span className="flex-1" />
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
      <button
        type="button"
        onClick={onAskInstead}
        className="text-muted-foreground hover:text-foreground w-full text-center text-xs underline-offset-2 hover:underline"
      >
        Ask the assistant something instead
      </button>
    </div>
  );
}

/** One question: its words, help line and answer box. */
function Question({
  field,
  values,
  number,
  total,
  onAnswer,
}: {
  field: CardField;
  values: Record<string, unknown>;
  number: number;
  total: number;
  onAnswer: (value: unknown) => void;
}) {
  const [draft, setDraft] = useState<unknown>(values[field.key] ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  const send = (text: string) => {
    const read = readAnswer(field, text);
    if ("problem" in read) return setProblem(read.problem);
    onAnswer(read.value);
  };
  // A file: a small upload button, and the file types it takes in the help line.
  const endpoint =
    field.kind === "picture"
      ? "imageUploader"
      : field.kind === "media"
        ? mediaEndpoint(field.typeKey ? values[field.typeKey] : field.fileType)
        : null;
  const hint =
    endpoint !== null
      ? `${field.required ? "Required" : "Optional"} · ${ENDPOINT_ACCEPT[endpoint].hint}`
      : field.kind === "medias"
        ? `${field.required ? "Required" : "Optional"} · pictures, videos or music`
        : hintText(field);
  const typed = typeof draft === "string" ? draft : typeof draft === "number" ? String(draft) : "";
  const counter =
    (field.kind === "text" || field.kind === "textarea") && field.maxLength
      ? `${[...typed].length}/${field.maxLength}`
      : null;

  return (
    <section className="border-primary/30 from-primary/10 via-card to-card rounded-xl border bg-linear-to-br p-3">
      <p className="flex items-start gap-2 text-sm font-medium">
        <MessageCircleQuestion className="text-primary mt-0.5 size-4 shrink-0" />
        <span className="flex-1">{questionText(field)}</span>
        {total > 1 && (
          <span className="text-muted-foreground text-[11px] font-normal">
            {number} of {total}
          </span>
        )}
      </p>
      <p className="text-muted-foreground mt-0.5 mb-2 pl-6 text-xs">{hint}</p>

      {field.kind === "choice" || field.kind === "switch" ? (
        <div className="flex flex-wrap gap-1.5">
          {(field.kind === "switch" ? ["Yes", "No"] : (field.options ?? [])).map((o) => (
            <button
              key={o}
              type="button"
              onClick={() => onAnswer(field.kind === "switch" ? o === "Yes" : o)}
              className="bg-card hover:border-primary/60 hover:bg-primary/5 rounded-full border px-3 py-1.5 text-xs font-medium"
            >
              {field.kind === "switch" ? o : choiceLabel(o)}
            </button>
          ))}
        </div>
      ) : field.kind === "text" || field.kind === "textarea" || field.kind === "number" ? (
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            send(typed);
          }}
        >
          <textarea
            autoFocus
            rows={field.kind === "textarea" ? 3 : 1}
            inputMode={field.kind === "number" ? "decimal" : undefined}
            value={typed}
            aria-label={field.label}
            onChange={(e) => {
              setDraft(e.target.value);
              setProblem(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(typed);
              }
            }}
            className={cn(
              "bg-card min-h-9 flex-1 resize-none rounded-lg border px-3 py-2 text-sm outline-none focus:ring-2",
              problem ? "border-destructive focus:ring-destructive/20" : "focus:ring-primary/20",
            )}
          />
          <Button type="submit" size="sm" aria-label="Send answer">
            <CornerDownLeft />
          </Button>
        </form>
      ) : endpoint !== null ? (
        <Dropzone
          endpoint={endpoint}
          shape="button"
          icon={<Upload className="size-4" />}
          label="Upload"
          value={undefined}
          onChange={(url) => url && onAnswer(url)}
        />
      ) : field.kind === "medias" ? (
        <Attachments
          files={Array.isArray(draft) ? (draft as Attachment[]) : []}
          onChange={setDraft}
          onDone={(files) => onAnswer(files)}
        />
      ) : (
        <div className="-mx-3 -my-2.5">
          <ActionFields
            fields={[field]}
            value={{ ...values, [field.key]: draft }}
            onChange={(next) => {
              const v = next[field.key];
              setDraft(v);
              setProblem(null);
              // A picture or file is the answer once it's uploaded.
              if ((field.kind === "picture" || field.kind === "media") && v) onAnswer(v);
            }}
            disabled={false}
          />
          {field.kind !== "picture" && field.kind !== "media" && (
            <div className="flex justify-end px-3 pb-2.5">
              <Button
                size="sm"
                onClick={() =>
                  field.kind === "medias"
                    ? onAnswer(Array.isArray(draft) ? draft : [])
                    : send(typed)
                }
              >
                Next
              </Button>
            </div>
          )}
        </div>
      )}

      {counter && !problem && (
        <p className="text-muted-foreground mt-1 text-right text-[11px]">{counter}</p>
      )}
      {problem && (
        <p role="alert" className="text-destructive mt-1 text-xs">
          {problem}
        </p>
      )}
    </section>
  );
}

type Attachment = { url: string; type: string };

/** A post's or bounty's files: a small "Attach" button, the list, and Next. */
function Attachments({
  files,
  onChange,
  onDone,
}: {
  files: Attachment[];
  onChange: (files: Attachment[]) => void;
  onDone: (files: Attachment[]) => void;
}) {
  return (
    <div className="space-y-1.5">
      {files.length > 0 && (
        <ul className="space-y-1">
          {files.map((m) => (
            <li
              key={m.url}
              className="bg-card flex items-center gap-2 rounded-md border px-2 py-1 text-xs"
            >
              <span className="text-muted-foreground w-12 shrink-0">{choiceLabel(m.type)}</span>
              <span className="min-w-0 flex-1 truncate">
                {decodeURIComponent(m.url.split("/").pop() ?? m.url)}
              </span>
              <button
                type="button"
                aria-label="Remove this file"
                onClick={() => onChange(files.filter((x) => x.url !== m.url))}
                className="text-muted-foreground hover:text-foreground"
              >
                <Trash2 className="size-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center gap-2">
        <MultiDropzone
          variant="icon"
          showList={false}
          label="Attach pictures, videos or music"
          only={{ accept: ATTACHMENT_ACCEPT, hint: "Pictures, videos or music" }}
          onUploaded={(up) =>
            onChange([
              ...files,
              ...up.flatMap((f) => {
                const type = mediaTypeOf(f.type);
                return type ? [{ url: f.url, type }] : [];
              }),
            ])
          }
        />
        <span className="text-muted-foreground flex-1 text-xs">
          {files.length ? `${files.length} added` : "Attach files"}
        </span>
        <Button size="sm" onClick={() => onDone(files)} disabled={files.length === 0}>
          Next
        </Button>
      </div>
    </div>
  );
}
