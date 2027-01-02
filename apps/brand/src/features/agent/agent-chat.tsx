"use client";

import { formatDistanceToNow } from "date-fns";
import {
  ArrowUp,
  History,
  Loader2,
  MapPin,
  MapPinOff,
  Plus,
  Sparkles,
  Square,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";

import { Button } from "@wadzzo/ui/poster/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@wadzzo/ui/poster/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@wadzzo/ui/poster/popover";
import { cn } from "@wadzzo/ui/lib/cn";
import { api } from "~/utils/api";
import type { ActingBrand } from "~/ui/form-card";

import { useAgentMap } from "./agent-map";
import { GuidedDock } from "./cards/guided-dock";
import { useGuided } from "./cards/guided-store";
import { PickBar } from "./cards/pick-on-map-card";
import { useHuntHandoff } from "./hunt-handoff";
import { useMapPick } from "./map-pick";
import { MessageList, QuestionDock, useChatOnMap } from "./message-list";
import { useAgentChat } from "./use-agent-chat";
import { useStored } from "./use-stored";
import { guidedProposal } from "./waiting-question";
import { WorkingIn } from "./working-in";

/** Questions to start from when an admin has picked several brands. */
const SEVERAL_ASKS = [
  "Compare these brands this month",
  "How many pins does each brand have?",
  "Which pins end this week?",
];

/** The three big starts (docs/assistant): each sends its sentence and the assistant leads. */
const STARTS = [
  {
    emoji: "📍",
    label: "Drop pins",
    hint: "Put collectibles on the map",
    say: "I want to drop pins.",
  },
  {
    emoji: "⭕",
    label: "Make a hotspot",
    hint: "An area that drops pins again and again",
    say: "I want to make a hotspot.",
  },
  {
    emoji: "🧩",
    label: "Make a hunt",
    hint: "Spots fans find to finish a puzzle",
    say: "I want to make a hunt.",
  },
];

/**
 * The brand assistant (docs/assistant): a floating chat over the Pins map ("map": pair with
 * <AgentMapLayer /> inside the map so its results appear there) or over any other portal page
 * ("page", mounted by the portal shell). Acts for `creatorId` (an admin picking a brand on the
 * map) or, when omitted, the signed-in brand.
 */
export function AgentChat({
  creatorId,
  brands: several,
  placement = "map",
}: {
  creatorId?: string;
  /** Every brand an admin has picked, when it is more than one (`creatorId` is the first). */
  brands?: ActingBrand[];
  placement?: "map" | "page";
}) {
  const pathname = usePathname() ?? "";
  const [openSaved, setOpenSaved] = useStored("wadzzo.agent.open");
  const open = openSaved === "1";
  const setOpen = (o: boolean) => setOpenSaved(o ? "1" : "0");

  const brandIds = useMemo(() => several?.map((b) => b.id), [several]);
  const chat = useAgentChat(creatorId, brandIds);
  useChatOnMap(chat);
  const overview = api.agent.overview.useQuery(
    { creatorId, page: pathname },
    { refetchOnWindowFocus: false, retry: false },
  );
  const { setHomeArea, clear } = useAgentMap();
  useEffect(() => {
    setHomeArea(overview.data?.homeArea?.feature ?? null);
  }, [overview.data, setHomeArea]);
  // A different brand (admin map) starts with a clean map layer.
  useEffect(() => clear, [creatorId, clear]);

  const picking = useMapPick((s) => s.active !== null);
  // "Type instead" brings the typing box back for the question waiting now.
  const [typingFor, setTypingFor] = useState<string | null>(null);
  const typing = typingFor !== null && chat.dockedQuestion?.block.id === typingFor;
  const setTyping = (on: boolean) =>
    setTypingFor(on ? (chat.dockedQuestion?.block.id ?? null) : null);
  // A portal change being asked as questions: its question takes the typing box's place.
  const guidedDone = useGuided((s) => s.byAction);
  const guided = guidedProposal(chat, (id) => guidedDone[id]?.done === true);
  const [askingFor, setAskingFor] = useState<string | null>(null);
  const askingInstead = guided !== null && askingFor === guided.block.actionId;
  // Places tapped in the chat go into a new hunt when its maker opens.
  useHuntHandoff();

  // Not a brand and not acting for one: no assistant.
  if (overview.error?.data?.code === "FORBIDDEN") return null;

  // Tapping places for the assistant: the map stays clear, with a small bar to finish.
  if (picking && placement === "map")
    return (
      <PickBar
        onAnswer={(answer) =>
          void chat.send(
            `📍 Picked ${answer.labels.length === 1 ? "1 place" : `${answer.labels.length} places`} on the map`,
            answer,
          )
        }
      />
    );

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          "bg-primary font-hud text-primary-foreground inline-flex items-center gap-2 rounded-full py-2.5 pr-4 pl-3 text-sm font-semibold shadow-lg transition-transform hover:scale-[1.03] active:scale-[0.98]",
          placement === "map"
            ? "absolute right-4 bottom-8 z-20"
            : "fixed right-4 bottom-24 z-30 lg:right-6 lg:bottom-6",
        )}
      >
        <Sparkles className="size-4" />
        {placement === "map" ? "Ask the map" : "Ask"}
        {chat.working && (
          <span
            className="bg-primary-foreground size-2 animate-pulse rounded-full"
            aria-label="Working"
          />
        )}
      </button>
    );
  }

  const isAdminView = Boolean(creatorId);
  const home = overview.data?.homeArea;
  const empty = chat.messages.length === 0 && !chat.working && !chat.pendingText && !chat.loading;

  return (
    <section
      className={cn(
        "bg-background fixed inset-0 z-40 flex flex-col",
        "lg:inset-auto lg:w-[380px] lg:overflow-hidden lg:rounded-2xl lg:border lg:shadow-2xl",
        placement === "map"
          ? "lg:bg-card/95 lg:absolute lg:right-4 lg:bottom-4 lg:z-20 lg:h-[min(720px,calc(100%-6rem))]"
          : "lg:bg-card lg:fixed lg:right-6 lg:bottom-6 lg:z-40 lg:h-[min(720px,calc(100dvh-3rem))]",
      )}
      aria-label="Assistant"
    >
      {/* Header */}
      <header className="flex items-center gap-2 border-b px-3 py-2.5">
        <span className="bg-primary text-primary-foreground flex size-8 shrink-0 items-center justify-center rounded-lg">
          <Sparkles className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <AssistantFor
            brands={several ?? (overview.data ? [overview.data.brand] : [])}
            maps={Boolean(several)}
          />
          {several ? null : home ? (
            <p
              className="text-muted-foreground flex items-center gap-1 truncate text-[11px]"
              title={home.source === "platform" ? "Your platform's default area" : "Your home area"}
            >
              <MapPin className="text-primary size-3 shrink-0" /> Searching {home.name} by default
            </p>
          ) : overview.data ? (
            <Link
              href={isAdminView ? "/admin/home-area" : "/settings?tab=home-area"}
              className="text-warning flex items-center gap-1 truncate text-[11px] hover:underline"
            >
              <MapPinOff className="size-3 shrink-0" /> No home area yet — set one
            </Link>
          ) : null}
          {!several && <WorkingIn creatorId={creatorId} />}
        </div>
        <Conversations
          creatorId={creatorId}
          currentId={chat.conversationId}
          onOpen={chat.openConversation}
          onNew={chat.newChat}
          disabled={chat.working}
        />
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={chat.newChat}
          disabled={chat.working || empty}
          aria-label="New chat"
          title="New chat"
        >
          <Plus />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={() => setOpen(false)}
          aria-label="Close assistant"
          title="Close"
        >
          <X />
        </Button>
      </header>

      {/* Conversation */}
      <div className="min-h-0 flex-1 scrollbar-thin overflow-y-auto">
        {empty ? (
          <Welcome
            suggestions={several ? SEVERAL_ASKS : (overview.data?.suggestions ?? []).slice(0, 3)}
            onPick={(s) => void chat.send(s)}
            brandName={several ? undefined : overview.data?.brand.name}
            hunts={!several}
          />
        ) : (
          <MessageList chat={chat} linkable={!isAdminView} />
        )}
      </div>

      {guided && !askingInstead ? (
        <div className="border-t p-2.5">
          <GuidedDock
            proposal={guided}
            onCancel={() => void chat.cancel(guided.block.actionId)}
            onAskInstead={() => setAskingFor(guided.block.actionId)}
          />
        </div>
      ) : chat.dockedQuestion && !typing ? (
        <div className="space-y-1 border-t p-2.5">
          <QuestionDock chat={chat} />
          {/* A choices card with its own "Something else…" box needs no second one. */}
          {!(
            chat.dockedQuestion.block.kind === "choices" && chat.dockedQuestion.block.allowOther
          ) && (
            <button
              type="button"
              onClick={() => setTyping(true)}
              className="text-muted-foreground hover:text-foreground w-full py-1 text-center text-xs underline-offset-2 hover:underline"
            >
              Type instead
            </button>
          )}
        </div>
      ) : (
        <>
          {askingInstead && (
            <button
              type="button"
              onClick={() => setAskingFor(null)}
              className="text-muted-foreground hover:text-foreground w-full border-t pt-2 text-center text-xs underline-offset-2 hover:underline"
            >
              Back to the questions about “{guided.block.summary}”
            </button>
          )}
          <Composer
            onSend={(t) => void chat.send(t)}
            several={Boolean(several)}
            busy={chat.working}
            onStop={() => void chat.stop()}
            canStop={chat.canStop}
          />
        </>
      )}
    </section>
  );
}

/**
 * Who the assistant works for: "Assistant for Wadzzo", "Assistant for Wadzzo, Clinton", and for
 * more "Assistant for Multiple Maps", where tapping "Multiple Maps" lists the brands.
 */
function AssistantFor({ brands, maps }: { brands: { id: string; name: string }[]; maps: boolean }) {
  const title = "font-hud text-sm font-semibold";
  if (!maps || brands.length <= 2)
    return (
      <p className={cn(title, "truncate")} title={brands.map((b) => b.name).join(", ")}>
        {brands.length ? `Assistant for ${brands.map((b) => b.name).join(", ")}` : "Assistant"}
      </p>
    );
  return (
    <p className={cn(title, "truncate")}>
      Assistant for{" "}
      <Popover>
        <PopoverTrigger className="decoration-primary underline decoration-2 underline-offset-4">
          Multiple Maps
        </PopoverTrigger>
        <PopoverContent align="start" className="w-60 p-0">
          <p className="text-muted-foreground border-b px-3 py-2 text-xs">
            Working for {brands.length} brands
          </p>
          <ul className="max-h-64 overflow-y-auto px-3 py-2 text-sm">
            {brands.map((b) => (
              <li key={b.id} className="truncate py-1">
                {b.name}
              </li>
            ))}
          </ul>
        </PopoverContent>
      </Popover>
    </p>
  );
}

function Welcome({
  suggestions,
  onPick,
  brandName,
  hunts,
}: {
  suggestions: string[];
  onPick: (s: string) => void;
  brandName?: string;
  /** Hunts are made for one brand: not offered with several. */
  hunts: boolean;
}) {
  return (
    <div className="flex min-h-full flex-col justify-end gap-4 px-4 py-6">
      <div>
        <p className="font-hud text-lg font-semibold">
          What would you like to do{brandName ? `, ${brandName}` : ""}?
        </p>
        <p className="text-muted-foreground mt-1 text-sm">
          Pick one and I&rsquo;ll guide you step by step, or just ask. Nothing changes until you
          confirm.
        </p>
      </div>
      <div className="flex flex-col gap-2">
        {STARTS.filter((b) => hunts || b.label !== "Make a hunt").map((b) => (
          <button
            key={b.say}
            type="button"
            onClick={() => onPick(b.say)}
            className="bg-card hover:border-primary/60 hover:bg-primary/5 border-foreground/10 flex min-h-14 items-center gap-3 rounded-2xl border-2 px-3 py-2.5 text-left transition-colors"
          >
            <span className="text-2xl leading-none" aria-hidden>
              {b.emoji}
            </span>
            <span className="min-w-0">
              <span className="font-hud block text-base font-semibold">{b.label}</span>
              <span className="text-muted-foreground block text-xs">{b.hint}</span>
            </span>
          </button>
        ))}
      </div>
      <p className="text-faint -mb-2 px-1 text-[11px] font-medium tracking-wide uppercase">
        Or ask
      </p>
      <div className="flex flex-col gap-1.5">
        {suggestions.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => onPick(s)}
            className="bg-card hover:border-primary/50 hover:bg-primary/5 border-foreground/10 rounded-[1.4rem] border-2 px-3 py-2 text-left text-sm transition-colors"
          >
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}

function Composer({
  onSend,
  busy,
  onStop,
  canStop,
  several,
}: {
  onSend: (text: string) => void;
  /** An admin is asking about several brands. */
  several: boolean;
  busy: boolean;
  /** While an answer runs, the send button is a Stop button. */
  onStop: () => void;
  canStop: boolean;
}) {
  const [text, setText] = useState("");
  const ref = useRef<HTMLTextAreaElement>(null);

  // Grow with the text, up to a few lines.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [text]);

  const submit = () => {
    if (!text.trim() || busy) return;
    onSend(text);
    setText("");
  };

  return (
    <form
      className="border-t p-2.5"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="bg-card focus-within:border-primary/60 border-foreground/10 flex items-end gap-2 rounded-[1.4rem] border-2 px-3 py-2">
        <textarea
          ref={ref}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          rows={1}
          maxLength={2000}
          placeholder={
            busy
              ? "Working on it…"
              : `Ask anything about ${several ? "these brands" : "your brand"}…`
          }
          className="placeholder:text-faint max-h-36 min-h-6 flex-1 resize-none bg-transparent text-sm outline-none"
          aria-label="Message the assistant"
        />
        {busy ? (
          <Button
            type="button"
            size="icon-sm"
            className="shrink-0 rounded-lg"
            disabled={!canStop}
            onClick={onStop}
            aria-label="Stop"
            title="Stop"
          >
            <Square className="fill-current" />
          </Button>
        ) : (
          <Button
            type="submit"
            size="icon-sm"
            className="shrink-0 rounded-lg"
            disabled={!text.trim()}
            aria-label="Send"
          >
            <ArrowUp />
          </Button>
        )}
      </div>
      <p className="text-faint mt-1 px-1 text-[10px]">Enter to send · Shift+Enter for a new line</p>
    </form>
  );
}

function Conversations({
  creatorId,
  currentId,
  onOpen,
  onNew,
  disabled,
}: {
  creatorId?: string;
  currentId: string | null;
  onOpen: (id: string) => void;
  onNew: () => void;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const utils = api.useUtils();
  const list = api.agent.conversations.useQuery({ creatorId }, { enabled: open });
  const remove = api.agent.deleteConversation.useMutation({
    // Keep the spinner until the list no longer shows the chat.
    onSuccess: async (_, v) => {
      await utils.agent.conversations.invalidate();
      if (v.id === currentId) onNew();
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={disabled}
          aria-label="Past chats"
          title="Past chats"
        >
          <History />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel>Past chats</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {list.isPending ? (
          <p className="text-muted-foreground px-2 py-3 text-xs">Loading…</p>
        ) : !list.data?.length ? (
          <p className="text-muted-foreground px-2 py-3 text-xs">No chats yet.</p>
        ) : (
          <div className="max-h-80 scrollbar-thin overflow-y-auto">
            {list.data.map((c) => {
              const deleting = remove.isPending && remove.variables.id === c.id;
              return (
                <DropdownMenuItem
                  key={c.id}
                  disabled={deleting}
                  onSelect={() => onOpen(c.id)}
                  className={cn(
                    "group gap-2",
                    c.id === currentId && "bg-accent",
                    deleting && "opacity-60",
                  )}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{c.title}</span>
                    <span className="text-muted-foreground block text-[11px]">
                      {formatDistanceToNow(new Date(c.updatedAt), {
                        addSuffix: true,
                      })}
                    </span>
                  </span>
                  {deleting ? (
                    <Loader2
                      className="text-muted-foreground size-3.5 animate-spin"
                      aria-label="Deleting"
                    />
                  ) : (
                    <button
                      type="button"
                      disabled={remove.isPending}
                      className="text-muted-foreground hover:text-destructive rounded p-1 opacity-0 group-hover:opacity-100 focus:opacity-100 disabled:pointer-events-none"
                      aria-label={`Delete “${c.title}”`}
                      onClick={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        remove.mutate({ creatorId, id: c.id });
                      }}
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  )}
                </DropdownMenuItem>
              );
            })}
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
