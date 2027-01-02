"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";

import type { ActionEdits, ActionStatus, AgentStep } from "@wadzzo/agent-contract";
import type { AgentMessage } from "@wadzzo/api/brand/routers/agent";
import type { WalletReport } from "./cards/wallet-report";
import { api, KEEP_PAGE } from "~/utils/api";

import { useSelectedLayer } from "~/features/pins/layers/selected-layer";

import { useStored } from "./use-stored";
import { waitingQuestion } from "./waiting-question";
import { useWorkingLayer } from "./working-in";
import { aiErrorToast, isAiLimit } from "~/ui/ai/ai-errors";

/** A short, stable name for a choice of brands (the ids themselves would make a very long key). */
export function choiceKey(ids: string[]): string {
  let h = 5381;
  for (const c of [...ids].sort().join()) h = (Math.imul(h, 33) ^ c.charCodeAt(0)) >>> 0;
  return `${ids.length}-${h.toString(36)}`;
}

/** How often to check on a running answer, so progress steps feel live. */
const POLL_MS = 600;

export type ActionState = {
  status: ActionStatus;
  /** `id`: what the change made (a new hunt's id, …). */
  result: {
    message?: string;
    pinJobId?: string;
    /** Made for several brands: every brand's pin job. */
    pinJobIds?: string[];
    id?: string;
    /** What the card held when confirmed: a made card shows that, not the AI's first version. */
    card?: { draft?: Record<string, unknown> };
  } | null;
};

/**
 * The map agent chat for one brand (`creatorId`; omitted = the caller's own):
 * the current conversation, sending, live progress of a running answer, and
 * confirming or cancelling proposals. The last conversation and a still-running
 * answer are remembered per brand, so a reload picks up where it left off.
 *
 * `brandIds`: every brand an admin has picked, when it is more than one (`creatorId` is the
 * first). Lookups cover them all and what is confirmed is made once for each; the chat is
 * remembered per choice of brands.
 */
export function useAgentChat(creatorId?: string, brandIds?: string[]) {
  const utils = api.useUtils();
  const key = `wadzzo.agent.${creatorId ?? "me"}${brandIds ? `+${choiceKey(brandIds)}` : ""}`;
  const [conversationId, setConversationId] = useStored(`${key}.conversation`);
  const [jobId, setJobId] = useStored(`${key}.job`);
  const [steps, setSteps] = useState<AgentStep[]>([]);
  const [pendingText, setPendingText] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  /** The layer the last message was sent in (undefined: nothing sent yet on this page). */
  const [sentLayer, setSentLayer] = useState<string | null | undefined>(undefined);
  const pickedLayer = useWorkingLayer(creatorId);
  // A layer is one brand's: with several, there is none.
  const workingLayer = brandIds ? null : pickedLayer;
  const layerNow = useCallback(
    () => (brandIds ? null : useSelectedLayer.getState().id),
    [brandIds],
  );
  /** The job behind the newest answer, for its cost (cleared when a new message is sent). */
  const [answerJob, setAnswerJob] = useState<string | null>(null);

  const conversation = api.agent.conversation.useQuery(
    { creatorId, id: conversationId ?? "" },
    {
      enabled: Boolean(conversationId),
      retry: false,
      refetchOnWindowFocus: false,
    },
  );
  // Deleted (or not this person's): behave as a new chat.
  const gone = conversation.error?.data?.code === "NOT_FOUND";
  const activeId = gone ? null : conversationId;

  // ── Live progress of the running answer ────────────────────────────────
  useEffect(() => {
    if (!jobId) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const tick = async () => {
      try {
        const data = await utils.client.agent.poll.query({ jobId });
        if (stopped) return;
        setSteps(data.steps);
        if (data.status === "completed") {
          if (data.message && activeId) {
            const message = data.message;
            utils.agent.conversation.setData({ creatorId, id: activeId }, (old) =>
              old && !old.messages.some((m) => m.id === message.id)
                ? { ...old, messages: [...old.messages, message] }
                : old,
            );
            // Fetch the new message's proposals (they start out pending).
            void utils.agent.conversation.invalidate({
              creatorId,
              id: activeId,
            });
          }
          void utils.agent.conversations.invalidate();
          setAnswerJob(jobId);
          setJobId(null);
          setSteps([]);
        } else if (data.status === "cancelled") {
          // Stopped (the chat's Stop, maybe in another tab): the portal saved "Stopped.".
          setJobId(null);
          setSteps([]);
          if (activeId) void utils.agent.conversation.invalidate({ creatorId, id: activeId });
        } else if (data.status === "failed") {
          setJobId(null);
          setSteps([]);
          setFailed(data.error ?? "The assistant couldn't finish. Please try again.");
        } else {
          timer = setTimeout(() => void tick(), POLL_MS);
        }
      } catch {
        if (stopped) return;
        setJobId(null);
        setSteps([]);
        setFailed("Lost track of the answer. Please ask again.");
      }
    };
    void tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [jobId, activeId, creatorId, utils, setJobId]);

  // ── Sending ────────────────────────────────────────────────────────────
  // Sending changes nothing on the page; the answer refreshes what it changed (below).
  const sendMutation = api.agent.send.useMutation({ meta: KEEP_PAGE });

  const send = useCallback(
    async (text: string, answer?: { messageId: string; blockId: string; labels: string[] }) => {
      const body = text.trim();
      if (!body || jobId || sendMutation.isPending) return;
      setFailed(null);
      setAnswerJob(null);
      setPendingText(body);
      try {
        const res = await sendMutation.mutateAsync({
          creatorId,
          conversationId: activeId ?? undefined,
          text: body,
          answer,
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          // Where the person is: the assistant answers for this page and works in this layer.
          page: window.location.pathname,
          layerId: layerNow(),
          brandIds,
        });
        setSentLayer(layerNow());
        const id = res.conversationId;
        utils.agent.conversation.setData({ creatorId, id }, (old) => {
          const messages = (old?.messages ?? []).map((m) =>
            m.id === answer?.messageId
              ? {
                  ...m,
                  blocks: m.blocks.map((b) =>
                    b.kind === "choices" && b.id === answer.blockId
                      ? { ...b, answered: answer.labels }
                      : b,
                  ),
                }
              : m,
          );
          // A refetch that finished meanwhile may already include it.
          const fresh = messages.some((m) => m.id === res.userMessage.id)
            ? messages
            : [...messages, res.userMessage];
          return {
            id,
            title: old?.title ?? body.slice(0, 80),
            actions: old?.actions ?? {},
            messages: fresh,
          };
        });
        setConversationId(id);
        setSteps([]);
        setJobId(res.jobId);
        void utils.agent.conversations.invalidate();
      } catch (err) {
        setFailed(err instanceof Error ? err.message : "Couldn't send. Please try again.");
        // Out of free AI uses: also offer the way to add a key.
        if (isAiLimit(err)) aiErrorToast(err);
      } finally {
        setPendingText(null);
      }
    },
    [
      creatorId,
      brandIds,
      layerNow,
      activeId,
      jobId,
      sendMutation,
      utils,
      setConversationId,
      setJobId,
    ],
  );

  // ── Stop and Regenerate (docs/assistant, "Stop, Regenerate, Copy") ─────
  const stopMutation = api.agent.stop.useMutation({ meta: KEEP_PAGE });
  const regenerateMutation = api.agent.regenerate.useMutation({ meta: KEEP_PAGE });

  /** Ends the running answer at once; the portal saves "Stopped." in its place. */
  const stop = useCallback(async () => {
    const running = jobId;
    if (!running || !activeId) return;
    setJobId(null);
    setSteps([]);
    try {
      const res = await stopMutation.mutateAsync({ creatorId, jobId: running });
      const message = res.message;
      if (message)
        utils.agent.conversation.setData({ creatorId, id: activeId }, (old) =>
          old && !old.messages.some((m) => m.id === message.id)
            ? { ...old, messages: [...old.messages, message] }
            : old,
        );
      // Finished meanwhile: its answer is saved; fetch it.
      else void utils.agent.conversation.invalidate({ creatorId, id: activeId });
    } catch (err) {
      setFailed(err instanceof Error ? err.message : "Couldn't stop. Please try again.");
      void utils.agent.conversation.invalidate({ creatorId, id: activeId });
    }
  }, [jobId, activeId, creatorId, stopMutation, utils, setJobId]);

  /** Asks again for the brand's last message: the newest answer is replaced. */
  const regenerate = useCallback(async () => {
    if (!activeId || jobId || regenerateMutation.isPending) return;
    setFailed(null);
    setAnswerJob(null);
    const old = utils.agent.conversation.getData({ creatorId, id: activeId });
    const last = old?.messages[old.messages.length - 1];
    if (last?.role !== "assistant") return;
    utils.agent.conversation.setData({ creatorId, id: activeId }, (o) =>
      o ? { ...o, messages: o.messages.filter((m) => m.id !== last.id) } : o,
    );
    try {
      const res = await regenerateMutation.mutateAsync({
        creatorId,
        conversationId: activeId,
        messageId: last.id,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        page: window.location.pathname,
        layerId: layerNow(),
        brandIds,
      });
      setSentLayer(layerNow());
      setSteps([]);
      setJobId(res.jobId);
      // The old answer's waiting changes were cancelled.
      void utils.agent.conversation.invalidate({ creatorId, id: activeId });
    } catch (err) {
      setFailed(err instanceof Error ? err.message : "Couldn't ask again. Please try again.");
      if (isAiLimit(err)) aiErrorToast(err);
      // Puts the old answer back.
      void utils.agent.conversation.invalidate({ creatorId, id: activeId });
    }
  }, [activeId, jobId, creatorId, brandIds, layerNow, regenerateMutation, utils, setJobId]);

  // ── Proposals ──────────────────────────────────────────────────────────
  const setActionState = useCallback(
    (actionId: string, state: ActionState) => {
      if (!activeId) return;
      utils.agent.conversation.setData({ creatorId, id: activeId }, (old) =>
        old ? { ...old, actions: { ...old.actions, [actionId]: state } } : old,
      );
    },
    [creatorId, activeId, utils],
  );

  const confirmMutation = api.agent.confirm.useMutation();
  const cancelMutation = api.agent.cancel.useMutation();

  const confirm = useCallback(
    async (actionId: string, edits?: ActionEdits) => {
      try {
        const r = await confirmMutation.mutateAsync({
          creatorId,
          actionId,
          edits,
          // New pins, hotspots and hunts go in the layer the brand is in (docs/layers).
          layerId: layerNow(),
          brandIds,
        });
        setActionState(actionId, {
          status: "done",
          result: {
            message: r.message,
            pinJobId: r.pinJobId,
            pinJobIds: r.pinJobIds,
            id: r.id,
          },
        });
        toast.success(r.message);
        // Pins, hotspots and events may have changed.
        void utils.maps.pin.invalidate();
        void utils.maps.layer.invalidate();
        void utils.maps.hunt.invalidate();
        void utils.events.invalidate();
        return true;
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Couldn't complete this change");
        if (activeId) void utils.agent.conversation.invalidate({ creatorId, id: activeId });
        return false;
      }
    },
    [creatorId, brandIds, layerNow, activeId, confirmMutation, setActionState, utils],
  );

  // A wallet change the card ran here (docs/assistant): recorded so the chat shows it done.
  const finishMutation = api.agent.finishInBrowser.useMutation();
  const finishInBrowser = useCallback(
    async (actionId: string, report: WalletReport) => {
      try {
        await finishMutation.mutateAsync({ creatorId, actionId, ...report });
        if (!report.ok) return true;
        setActionState(actionId, {
          status: "done",
          result: { message: report.message, pinJobId: undefined, id: report.id },
        });
        toast.success(report.message);
        void utils.fan.invalidate();
        return true;
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Couldn't record this change");
        return false;
      }
    },
    [creatorId, finishMutation, setActionState, utils],
  );

  const cancel = useCallback(
    async (actionId: string) => {
      try {
        await cancelMutation.mutateAsync({ creatorId, actionId });
        setActionState(actionId, { status: "cancelled", result: null });
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "Couldn't cancel");
      }
    },
    [creatorId, cancelMutation, setActionState],
  );

  const newChat = useCallback(() => {
    if (jobId) return;
    setConversationId(null);
    setFailed(null);
    setAnswerJob(null);
  }, [jobId, setConversationId]);

  const messages: AgentMessage[] = useMemo(
    () => (activeId ? (conversation.data?.messages ?? []) : []),
    [activeId, conversation.data],
  );

  const working = Boolean(jobId) || sendMutation.isPending || regenerateMutation.isPending;
  const dockedQuestion = waitingQuestion({ messages, working, pendingText });

  return {
    /** The question waiting for a tap, shown in place of the typing box (null: none). */
    dockedQuestion,
    /** The brand this chat acts for (an admin's pick); undefined = the signed-in brand. */
    creatorId,
    /** How many brands a confirmed change is made for. */
    brandCount: brandIds?.length ?? 1,
    conversationId: activeId,
    messages,
    actions: (activeId ? (conversation.data?.actions ?? {}) : {}) as Record<string, ActionState>,
    loading: Boolean(activeId) && conversation.isPending,
    /** True from send until the answer arrives. */
    working,
    pendingText,
    steps,
    failed,
    /** The newest answer's job, for its cost coin. */
    answerJob,
    /** The layer's name when the brand switched layers since its last message, else null. */
    layerMoved:
      sentLayer !== undefined && sentLayer !== (workingLayer?.id ?? null)
        ? (workingLayer?.name ?? "Regular drops")
        : null,
    send,
    /** Stop shows while an answer runs; it can stop once the answer has started. */
    canStop: Boolean(jobId),
    stop,
    regenerate,
    confirm,
    finishInBrowser,
    cancel,
    confirming: confirmMutation.isPending ? confirmMutation.variables.actionId : undefined,
    cancelling: cancelMutation.isPending ? cancelMutation.variables.actionId : undefined,
    newChat,
    openConversation: setConversationId,
  };
}

export type AgentChatState = ReturnType<typeof useAgentChat>;
