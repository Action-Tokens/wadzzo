# Answer Controls (Stop, Regenerate, Copy) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The brand assistant gets a Stop button while it answers, and Copy and Regenerate under its answers.

**Architecture:** Stop is a new job status, `CANCELLED`, in the plain-text `jobs.status` column: the portal sets it and saves the "Stopped." answer itself; the worker checks it before each AI call and tool step and ends without saving. Regenerate is one portal action: delete the newest answer, cancel its waiting changes, queue a new `agent_run` job for the brand's last message. Copy is browser-only.

**Tech Stack:** `@wadzzo/jobs` (raw SQL, PGlite tests), tRPC 11 router `packages/api/src/brand/routers/agent.ts`, LangChain worker `apps/express-wadzzo/src/agent`, React chat `apps/brand/src/features/agent`.

**Spec:** `docs/superpowers/specs/2026-12-24-answer-controls-design.md`

## Global Constraints

- No database migration: `CANCELLED` is a value of the existing text column.
- The stopped answer's text is exactly `Stopped.`; Copy's toast is exactly `Copied`.
- Regenerate shows under the newest answer only, and only when nothing is running.
- Only someone who may act for the brand, in their own conversation, can stop or regenerate.
- Don't commit or push unless the owner asks; never add Claude attribution.

## Review Focus

1. Stop pressed in the same instant the worker finishes: one answer, never a stuck "working" chat.
2. Stop, then send a new message at once: the new message runs (the stopped job doesn't block it).
3. Regenerate on an answer whose change is open in the question dock: the dock closes (change cancelled).
4. Regenerate after a reload (job id not in memory): works from the conversation alone.
5. Another brand's or another user's job/conversation id: refused, nothing changes.

---

### Task 1: `CANCELLED` jobs

**Files:**
- Modify: `packages/jobs/src/queue.ts`, `packages/api/src/brand/lib/jobs.ts`
- Test: `packages/jobs/src/queue.test.ts`

**Interfaces:**
- Produces: `JobStatus` gains `"CANCELLED"`; `cancelJob(db: SqlDb, id: string, now?: Date): Promise<boolean>` (true when it stopped a QUEUED or RUNNING job); `isJobCancelled(db: SqlDb, id: string): Promise<boolean>`; the portal's `STATUS` maps `CANCELLED → "cancelled"`.

- [ ] **Step 1: Failing tests** in `queue.test.ts`, `describe("stopping a job")`:
  - `"stops a running job, and finishing it later keeps it stopped"`: enqueue, claim, `cancelJob` → `true`; `completeJob(db, id, {x:1})`; `getJob` → `status === "CANCELLED"`; `isJobCancelled` → `true`.
  - `"failing a stopped job keeps it stopped"`: claim, cancel, `failJob` → still `CANCELLED`.
  - `"does nothing to a finished job"`: claim, complete, `cancelJob` → `false`, status `SUCCEEDED`.
  - `"a stopped queued job is never claimed"`: enqueue, cancel, `claimJob` → `null`.
- [ ] **Step 2:** `pnpm --filter @wadzzo/jobs exec vitest run src/queue.test.ts` → FAIL (`cancelJob` not a function).
- [ ] **Step 3:** Add `cancelJob` (`UPDATE … SET status='CANCELLED', "lockedAt"=NULL, "lockedBy"=NULL WHERE id=$1 AND status IN ('QUEUED','RUNNING')`, return affected > 0) and `isJobCancelled`; add `AND status <> 'CANCELLED'` to `completeJob` and `failJob`; map `CANCELLED` in `packages/api/src/brand/lib/jobs.ts`.
- [ ] **Step 4:** same command → PASS; `pnpm --filter @wadzzo/api exec tsc --noEmit` clean.

### Task 2: the worker stops

**Files:**
- Modify: `apps/express-wadzzo/src/agent/run.ts`, `apps/express-wadzzo/src/agent/agent.ts`, `packages/agent-contract/src/index.ts`
- Test: `apps/express-wadzzo/src/agent/run.test.ts` (new)

**Interfaces:**
- Consumes: `isJobCancelled` (Task 1).
- Produces: `AgentRunResult = { messageId: string } | { stopped: true }`; `class StoppedError extends Error`; `Run.checkStop(): Promise<void>` throws `StoppedError` when the job is cancelled.

- [ ] **Step 1: Failing tests** in `run.test.ts` (mock `@wadzzo/jobs`' `isJobCancelled` and `../lib/db` as `store.test.ts` mocks its imports): `"checkStop throws StoppedError once the job is stopped"` and `"checkStop lets a running job go on"`.
- [ ] **Step 2:** `pnpm --filter @wadzzo/express exec vitest run src/agent/run.test.ts` → FAIL.
- [ ] **Step 3:** Implement; in `runAgent` call `await run.checkStop()` before each `ai.run(...)` and before each `callTool`; a `StoppedError` (caught before the generic catch) returns `{ stopped: true }` without `saveAnswer` and without `run.flush()`. Also check once right before `saveAnswer`.
- [ ] **Step 4:** PASS; whole express suite green.

### Task 3: portal actions `agent.stop` and `agent.regenerate`

**Files:**
- Modify: `packages/api/src/brand/routers/agent.ts`
- Test: `packages/api/src/brand/__tests__/agent-answer-controls.db.test.ts` (new, same setup as `agent-run-action.db.test.ts`)

**Interfaces:**
- Consumes: `cancelJob` (Task 1).
- Produces:
  - `agent.stop({ creatorId?, jobId }) → { stopped: boolean; message: AgentMessage | null }`: checks the job is an `agent_run` of this brand whose payload's conversation belongs to the caller; when `cancelJob` returns true, saves an assistant message `Stopped.` in that conversation and returns it; otherwise `{ stopped: false, message: null }`.
  - `agent.regenerate({ creatorId?, conversationId, timeZone?, page?, layerId? }) → { jobId: string; removedMessageId: string }`: refuses (`RESOURCE_CONFLICT`, "Wait for the answer to finish first.") when an `agent_run` job for this conversation is QUEUED or RUNNING, and when the newest message isn't an assistant one; deletes that message; sets its conversation's `pending` AgentActions whose ids appear in its blocks to `cancelled`; queues `agent_run` through the same payload builder as `send` (extract `runPayload(ctx, brand, conversationId, input)` used by both), inside `withAiJob` like `send`.
- [ ] **Step 1: Failing tests:** `"stop ends a running answer and says Stopped."` (status CANCELLED, newest message text `Stopped.`); `"stop on a finished answer changes nothing"`; `"stop refuses another user's job"`; `"regenerate replaces the newest answer and cancels its waiting change"` (message gone, action `cancelled`, a new QUEUED job whose payload has the conversation id, user message count unchanged); `"regenerate waits while an answer is running"`; `"regenerate refuses when the newest message is the brand's"`.
- [ ] **Step 2:** run the new file with the test-DB command (docs/assistant) → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** PASS; all `*.db.test.ts` green.

### Task 4: the chat's buttons

**Files:**
- Modify: `apps/brand/src/features/agent/use-agent-chat.ts`, `agent-chat.tsx` (Composer), `message-list.tsx` (Answer)
- Create: `apps/brand/src/features/agent/answer-controls.ts` (+ `answer-controls.test.ts`)

**Interfaces:**
- Consumes: `agent.stop`, `agent.regenerate` (Task 3).
- Produces: `canRegenerate(chat: { messages; working; pendingText }, messageId: string): boolean` (newest message, assistant, nothing running); `chat.stop(): Promise<void>`; `chat.regenerate(): Promise<void>`.

- [ ] **Step 1: Failing tests** in `answer-controls.test.ts`: `"only the newest answer can be regenerated"`, `"not while an answer is running or being sent"`, `"not when the newest message is the brand's"`.
- [ ] **Step 2:** `pnpm --filter @wadzzo/brand exec vitest run src/features/agent/answer-controls.test.ts` → FAIL.
- [ ] **Step 3:** Implement `canRegenerate`. `stop()`: stop polling at once (clear job, steps), call `agent.stop` with `meta: KEEP_PAGE`, add its message to the cache (or refetch the conversation when `stopped` is false). Poll status `cancelled` no longer sets the "couldn't finish" error. `regenerate()`: remove the newest answer from the cache, call `agent.regenerate` (`meta: KEEP_PAGE`, same timeZone/page/layerId as `send`), set the job id; on error restore by refetching and show the error like `send`. Composer: while `busy`, the send button is a ■ Stop button (`aria-label="Stop"`) calling `chat.stop`. Answer: a row with Copy (`aria-label="Copy"`, clipboard + toast `Copied`) on every answer with text, and Regenerate (`aria-label="Regenerate"`) when `canRegenerate`.
- [ ] **Step 4:** PASS; brand `tsc`, `eslint`, agent tests green.

### Task 5: docs, browser walk, full checks

- [ ] Add "Stop, Regenerate, Copy" to `docs/assistant/README.md`.
- [ ] Browser (local brand, Admin row removed and restored as before): ask something with web search, press Stop → "Stopped.", type again; Regenerate on an answer → one user message, new answer; Regenerate on an answer with a guided change → dock closes; Copy → "Copied".
- [ ] `pnpm turbo run typecheck lint test --continue` → 62/62; all db tests green.
