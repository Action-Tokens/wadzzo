"use client";

import { AlertTriangle, Check, Copy, RotateCcw } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";

import { Button } from "@wadzzo/ui/poster/button";
import type { AgentBlock } from "@wadzzo/agent-contract";
import type { AgentMessage } from "@wadzzo/api/brand/routers/agent";

import { useAgentMap, type AgentMarker } from "./agent-map";
import { ChoicesCard } from "./cards/choices-card";
import { OpenPageCard } from "./cards/open-page-card";
import { PickOnMapCard } from "./cards/pick-on-map-card";
import { ProposalCard } from "./cards/proposal-card";
import { ReportCard } from "./cards/report-card";
import {
  AnnouncementsCard,
  CollectorsCard,
  EventsCard,
  HotspotsCard,
  PinsCard,
  PlacesCard,
} from "./cards/result-cards";
import { DoneSteps, LiveSteps } from "./progress-steps";
import type { AgentChatState } from "./use-agent-chat";
import { canRegenerate } from "./answer-controls";
import { huntMarkers } from "./cards/hunt-card";
import { madeHunt, mapAfter } from "./map-pick";
import { AiCostNote } from "~/ui/ai/shared";

/** Markers for a card that has places on the map, else null. */
function markersOf(block: AgentBlock): AgentMarker[] | null {
  switch (block.kind) {
    case "places":
      return block.items.map((p) => ({
        id: p.key,
        lat: p.lat,
        lng: p.lng,
        title: p.title,
        kind: p.kind,
        muted: p.alreadyPinned,
      }));
    case "pins":
      return block.items.map((p) => ({
        id: p.id,
        lat: p.lat,
        lng: p.lng,
        title: p.title,
        kind: "pin",
      }));
    case "events":
      return block.items.flatMap((e) =>
        e.lat != null && e.lng != null
          ? [
              {
                id: e.id,
                lat: e.lat,
                lng: e.lng,
                title: e.title,
                kind: "event" as const,
              },
            ]
          : [],
      );
    case "proposal":
      if (block.action.type === "create_hunt") return huntMarkers(block.action.hunt);
      return block.action.type === "create_pins"
        ? block.action.items.map((p) => ({
            id: p.key,
            lat: p.lat,
            lng: p.lng,
            title: p.title,
            kind: p.kind,
          }))
        : null;
    default:
      return null;
  }
}

/** The places most recently tapped for the assistant, up to message `upTo` (for the hunt maker). */
function lastPicked(messages: AgentMessage[], upTo: string) {
  const end = messages.findIndex((m) => m.id === upTo);
  for (const m of messages.slice(0, end + 1).reverse())
    for (const b of [...m.blocks].reverse())
      if (b.kind === "pick_on_map" && b.answered?.length) return b.answered;
  return undefined;
}

/**
 * The chat's places on the map (used by the chat window, which stays open when the list doesn't):
 * the newest answer's places; another chat's places go away.
 */
export function useChatOnMap(chat: AgentChatState) {
  const show = useAgentMap((s) => s.show);
  const clear = useAgentMap((s) => s.clear);
  const { messages } = chat;
  const last = messages[messages.length - 1];
  const shownChat = useRef(chat.conversationId);
  // A yes/no, not the actions object (a new one each render when there is no chat).
  const newestMade = useMemo(() => {
    const newest = [...(last?.role === "assistant" ? last.blocks : [])]
      .reverse()
      .find((b) => markersOf(b)?.length);
    return Boolean(newest && madeHunt(newest, chat.actions));
  }, [last, chat.actions]);
  useEffect(() => {
    const before = shownChat.current;
    shownChat.current = chat.conversationId;
    // A hunt just made is drawn with every saved hunt: the chat's preview goes.
    if (newestMade) return clear();
    const block = [...(last?.role === "assistant" ? last.blocks : [])]
      .reverse()
      .find((b) => markersOf(b)?.length);
    const next = mapAfter({ before, now: chat.conversationId, hasPlaces: Boolean(block) });
    if (next === "clear") clear();
    if (next !== "show" || !last || !block) return;
    // A hunt's start and spots are joined in order, like the hunt maker's trail.
    const hunt = block.kind === "proposal" && block.action.type === "create_hunt";
    show(`${last.id}:${block.id}`, markersOf(block)!, hunt);
  }, [last, chat.conversationId, newestMade, show, clear]);
}

export function MessageList({ chat, linkable }: { chat: AgentChatState; linkable: boolean }) {
  const end = useRef<HTMLDivElement>(null);
  const { messages, working, steps, pendingText, failed } = chat;
  const last = messages[messages.length - 1];

  // Keep the newest message in view.
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [messages.length, steps.length, working, pendingText, failed]);

  const lastUserText = [...messages].reverse().find((m) => m.role === "user")?.text;

  return (
    <div className="space-y-4 px-3 py-4">
      {messages.map((m) =>
        m.role === "user" ? (
          <UserBubble key={m.id} text={m.text} />
        ) : (
          <Answer
            key={m.id}
            message={m}
            chat={chat}
            linkable={linkable}
            costJob={m.id === last?.id && !working && !pendingText ? chat.answerJob : null}
          />
        ),
      )}
      {chat.layerMoved && !working && !pendingText && (
        <p className="text-muted-foreground text-center text-[11px]">
          Now working in {chat.layerMoved}
        </p>
      )}
      {pendingText && <UserBubble text={pendingText} />}
      {working && <LiveSteps steps={steps} />}
      {failed && !working && (
        <div className="border-destructive/30 bg-destructive/5 text-destructive flex items-start gap-2 rounded-xl border px-3 py-2 text-xs">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
          <span className="flex-1">{failed}</span>
          {lastUserText && (
            <Button
              size="sm"
              variant="ghost"
              className="-my-1 h-7"
              onClick={() => void chat.send(lastUserText)}
            >
              <RotateCcw /> Retry
            </Button>
          )}
        </div>
      )}
      <div ref={end} />
    </div>
  );
}

function UserBubble({ text }: { text: string }) {
  return (
    <div className="flex justify-end">
      <p className="bg-primary text-primary-foreground max-w-[85%] rounded-2xl rounded-tr-sm px-3 py-2 text-sm whitespace-pre-wrap">
        {text}
      </p>
    </div>
  );
}

function Answer({
  message,
  chat,
  linkable,
  costJob,
}: {
  message: AgentMessage;
  chat: AgentChatState;
  linkable: boolean;
  /** The newest answer's job, for its cost coin (on the row with Copy and Regenerate). */
  costJob: string | null;
}) {
  const isLatest = chat.messages[chat.messages.length - 1]?.id === message.id;
  const again = canRegenerate(chat, message.id);
  return (
    <div className="group/answer space-y-2">
      <DoneSteps steps={message.steps} />
      {message.text && (
        <p className="text-sm leading-relaxed whitespace-pre-wrap">{message.text}</p>
      )}
      {message.blocks
        .filter((b) => b.id !== chat.dockedQuestion?.block.id)
        .map((b) => (
          <Block
            key={b.id}
            block={b}
            message={message}
            chat={chat}
            linkable={linkable}
            canAnswer={isLatest && !chat.working}
          />
        ))}
      {(message.text || again || costJob) && (
        <div className="-ml-1.5 flex items-center gap-0.5">
          {message.text && <CopyButton text={message.text} />}
          {again && (
            <button
              type="button"
              onClick={() => void chat.regenerate()}
              aria-label="Regenerate"
              title="Regenerate"
              className={ANSWER_BUTTON}
            >
              <RotateCcw className="size-3.5" />
            </button>
          )}
          {costJob && (
            <AiCostNote
              target={{ since: new Date(0), jobId: costJob }}
              className="ml-1.5"
              done="Answer ready"
            />
          )}
        </div>
      )}
    </div>
  );
}

const ANSWER_BUTTON =
  "text-muted-foreground hover:text-foreground hover:bg-muted inline-flex size-7 items-center justify-center rounded-md transition-colors";

/** Copies an answer's text (docs/assistant, "Stop, Regenerate, Copy"). */
function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(
          () => {
            setCopied(true);
            toast.success("Copied");
            setTimeout(() => setCopied(false), 1500);
          },
          () => toast.error("Couldn't copy"),
        );
      }}
      aria-label="Copy"
      title="Copy"
      className={ANSWER_BUTTON}
    >
      {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
    </button>
  );
}

function Block({
  block,
  message,
  chat,
  linkable,
  canAnswer,
}: {
  block: AgentBlock;
  message: AgentMessage;
  chat: AgentChatState;
  linkable: boolean;
  canAnswer: boolean;
}) {
  switch (block.kind) {
    case "choices":
      return (
        <ChoicesCard
          block={block}
          disabled={!canAnswer}
          onAnswer={(labels) =>
            void chat.send(labels.join(", "), {
              messageId: message.id,
              blockId: block.id,
              labels,
            })
          }
        />
      );
    case "places":
      return <PlacesCard block={block} />;
    case "pins":
      return <PinsCard block={block} linkable={linkable} />;
    case "hotspots":
      return <HotspotsCard block={block} linkable={linkable} />;
    case "events":
      return <EventsCard block={block} linkable={linkable} />;
    case "announcements":
      return <AnnouncementsCard block={block} />;
    case "collectors":
      return <CollectorsCard block={block} />;
    case "report":
      return <ReportCard block={block} />;
    case "pick_on_map":
      return <PickOnMapCard block={block} messageId={message.id} disabled={!canAnswer} />;
    case "open_page":
      return <OpenPageCard block={block} spots={lastPicked(chat.messages, message.id)} />;
    case "proposal":
      return (
        <ProposalCard
          block={block}
          creatorId={chat.creatorId}
          brandCount={chat.brandCount}
          state={chat.actions[block.actionId]}
          busy={chat.confirming === block.actionId}
          cancelling={chat.cancelling === block.actionId}
          onConfirm={(edits) => chat.confirm(block.actionId, edits)}
          onFinishInBrowser={(report) => chat.finishInBrowser(block.actionId, report)}
          onCancel={() => void chat.cancel(block.actionId)}
        />
      );
  }
}

/** The waiting question as a card at the bottom of the panel. */
export function QuestionDock({ chat }: { chat: AgentChatState }) {
  const q = chat.dockedQuestion;
  if (!q) return null;
  return <Block block={q.block} message={q.message} chat={chat} linkable={false} canAnswer />;
}
