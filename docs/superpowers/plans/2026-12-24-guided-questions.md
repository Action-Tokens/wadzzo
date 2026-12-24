# Guided Questions in the Brand Chat Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A portal change from the brand chat is asked one question at a time (with hints, Skip, Back) and ends in a short summary with the confirm button, instead of one form card.

**Architecture:** The browser walks through the change's card boxes (`CardField[]`, already sent with every `run_action` proposal). Pure helpers make the questions, hints and answer checks; a small zustand store keeps each proposal's progress; a dock at the bottom of the chat asks the current question, the message list shows the asked questions as bubbles, and the proposal card becomes a summary with Confirm / Change something / Cancel. The task server only changes what the AI says around the card.

**Tech Stack:** Next 16 + React 19 (apps/brand), zustand, vitest; LangChain tools (apps/express-wadzzo); zod 4 JSON Schema (packages/api).

**Spec:** `docs/superpowers/specs/2026-12-24-guided-questions-design.md`

## Global Constraints

- Only what the AI's input doesn't already fill is asked; what it filled shows in the summary.
- Nothing changes until the last button; progress lives in the browser only.
- Every `run_action` proposal with fields is guided; hunts, pins, announcements and events keep their cards.
- Plain words in every question, hint and problem message (the owner is not a developer; English is not their first language).
- Never commit or push unless the owner asks; never add Claude attribution.

## Review Focus

1. A value the AI filled that breaks the rules (too long, below the minimum): asked again, not shown as done.
2. A required question: no Skip, and Next stays off while the answer is empty.
3. "Skip the rest" only when every remaining question is optional.
4. Reloading mid-way: the questions start again from the AI's values; nothing half-saved.
5. Two proposals in one answer: the dock asks the first unfinished one, then the next.

---

### Task 1: Minimum length on a card box

**Files:**
- Modify: `packages/agent-contract/src/index.ts` (`CardField.minLength?: number`)
- Modify: `packages/api/src/brand/assistant/fields.ts` (`fieldFor`: text keeps `minLength` when > 0)
- Test: `packages/api/src/brand/assistant/__tests__/fields.test.ts`

- [ ] **Step 1:** test "a text box says its shortest and longest": `cardFields(shapeOf(z.object({ code: z.string().min(1).max(12) })))[0]` matches `{ minLength: 1, maxLength: 12 }`.
- [ ] **Step 2:** run `pnpm exec vitest run src/brand/assistant/__tests__/fields.test.ts` → FAIL (no minLength).
- [ ] **Step 3:** add the field and set it in `fieldFor`.
- [ ] **Step 4:** run again → PASS; `pnpm exec tsc --noEmit` clean.

### Task 2: Questions, hints and answer checks

**Files:**
- Create: `apps/brand/src/features/agent/cards/guided.ts`
- Test: `apps/brand/src/features/agent/cards/guided.test.ts`

**Interfaces:**
- Produces:
  - `guidedQuestions(fields: CardField[], input: Record<string, unknown>): CardField[]` — every non-summary box whose value is empty (undefined, null, "", []) or breaks its rules (`readAnswer` on the text of a string value gives a problem), in field order.
  - `questionText(f: CardField): string` — required: "What's the {label}?"; optional: "Any {label}?"; picture/media: "Upload the {label}"; medias: "Add pictures, videos or music?"; choice: "Pick the {label}"; switch: "{Label}?". Labels lowercased inside sentences.
  - `hintText(f: CardField): string` — parts joined by " · ": "Required" or "Optional"; text: "{min}–{max} characters" / "up to {max} characters" / "at least {min} characters"; number: "a number from {min} to {max}" / "{min} or more" / "up to {max}" / "a number"; picture: "PNG, JPG, WEBP or GIF"; datetime: "a date and time"; color: "a colour".
  - `readAnswer(f: CardField, text: string): { value: unknown } | { problem: string }` — trims; empty required → "{Label} is needed."; empty optional → `{ value: undefined }`; too long → "That's {n} characters: up to {max}, please."; too short → "At least {min} characters, please."; number not a number → "Please type a number."; out of range → "That's less than {min}." / "That's more than {max}."; datetime → ISO string or "Please pick a date and time."; color → `#rrggbb` or "Please pick a colour.".
  - `answerText(f: CardField, value: unknown): string` — empty "—"; switch "Yes"/"No"; choice `choiceLabel`; picture/media "uploaded"; medias "{n} file(s)"; datetime local date and time; else the text.

- [ ] **Step 1:** tests:
  - "asks only what isn't filled" — fields name(text, req), description(textarea, opt), price(number, req, min 0) with input `{ name: "Cap", price: 5 }` → keys `["description"]`.
  - "asks again a value that breaks the rules" — name maxLength 5, input `{ name: "Too long name" }` → `["name"]`.
  - "never asks a summary box".
  - hints: `{kind:"text",required:true,minLength:1,maxLength:12}` → "Required · 1–12 characters"; optional textarea max 500 → "Optional · up to 500 characters"; number min 0 max 100 → "Required · a number from 0 to 100".
  - answers: "Hello" for max 3 → problem "That's 5 characters: up to 3, please."; "" for required → problem "Name is needed."; "" for optional → `{ value: undefined }`; "abc" for number → "Please type a number."; "7" → `{ value: 7 }`.
  - questions: required "code" → "What's the code?"; optional "description" → "Any description?"; picture "thumbnail" → "Upload the thumbnail".
- [ ] **Step 2:** `pnpm exec vitest run src/features/agent/cards/guided.test.ts` → FAIL (module missing).
- [ ] **Step 3:** write `guided.ts` (reuse `choiceLabel` from `./action-fields`).
- [ ] **Step 4:** run → PASS.

### Task 3: Progress store

**Files:**
- Create: `apps/brand/src/features/agent/cards/guided-store.ts`
- Test: `apps/brand/src/features/agent/cards/guided-store.test.ts`

**Interfaces:**
- Produces:
  - `type GuidedState = { keys: string[]; at: number; answers: Record<string, unknown>; skipped: string[]; editing: boolean; done: boolean }`
  - `startGuided(keys: string[]): GuidedState` (done when keys is empty)
  - `type GuidedEvent = { type: "answer"; value: unknown } | { type: "skip" } | { type: "skipRest" } | { type: "back" } | { type: "edit"; key: string }`
  - `guidedStep(s: GuidedState, e: GuidedEvent): GuidedState` — answer/skip records the current key and moves on (done at the end, or at once while `editing`); back moves one up (not below 0) and clears done; edit jumps to the key (appending it when the AI had filled it) with `editing: true`; skipRest skips every remaining key and is done.
  - `canSkipRest(s: GuidedState, fields: CardField[]): boolean` — every remaining key is optional and there is more than one left.
  - `useGuided` zustand store: `byAction: Record<string, GuidedState>`, `start(actionId, keys)` (keeps an existing state), `step(actionId, e)`.

- [ ] **Step 1:** tests for each event (answer moves on and finishes, skip, back at 0 stays 0, edit of an asked key then answer → done, edit of an AI-filled key appends it, skipRest), and `canSkipRest` true only with optional remaining keys.
- [ ] **Step 2:** run → FAIL.
- [ ] **Step 3:** write the reducer and the store (zustand `create`, like `map-pick.ts`).
- [ ] **Step 4:** run → PASS.

### Task 4: The chat asks

**Files:**
- Modify: `apps/brand/src/features/agent/waiting-question.ts` (+ `guidedProposal(chat)`)
- Test: `apps/brand/src/features/agent/waiting-question.test.ts`
- Create: `apps/brand/src/features/agent/cards/guided-dock.tsx` (the current question: text, hint, the one box via `ActionFields fields={[f]}`, Next, Back, Skip, Skip the rest, Cancel; a choice or switch tap and a finished upload answer at once; a problem from `readAnswer` shows under the box)
- Create: `apps/brand/src/features/agent/cards/guided-transcript.tsx` (asked questions as assistant bubbles, answers as the brand's bubbles, skipped as "Skipped")
- Modify: `apps/brand/src/features/agent/cards/proposal-card.tsx` (run_action with fields: while not done, show the transcript only; when done, a summary list `label: answerText` of every non-summary box, the confirm button as now, "Change something" listing the answers to edit; the input sent = proposal input + answers)
- Modify: `apps/brand/src/features/agent/agent-chat.tsx` (dock in place of the typing box while a guided proposal is unfinished; "Ask the assistant instead" shows the typing box, as "Type instead" does)

**Interfaces:**
- Consumes: Tasks 2–3.
- Produces: `guidedProposal(chat: { messages; working; pendingText }): { message: AgentMessage; block: ProposalBlock } | null` — the first pending `run_action` proposal with fields in the newest assistant message.

- [ ] **Step 1:** tests in `waiting-question.test.ts`: finds the pending run_action with fields; null while working; skips a done one and finds the second; null for a hunt proposal.
- [ ] **Step 2:** run → FAIL. **Step 3:** write it. **Step 4:** PASS.
- [ ] **Step 5:** build the dock, transcript and summary; the dock starts the store with `guidedQuestions(fields, input).map(f => f.key)`; a proposal with nothing to ask goes straight to the summary.
- [ ] **Step 6:** `pnpm exec tsc --noEmit`, `pnpm exec eslint src/features/agent`, `pnpm exec vitest run src/features/agent` → clean and green.

### Task 5: What the AI says

**Files:**
- Modify: `apps/express-wadzzo/src/agent/tools/engine.ts` (run_action's reply for a change: "The chat now asks the person the remaining questions itself. Reply with one short line, e.g. "Got it: … A few questions." Don't ask them yourself.")
- Modify: `apps/express-wadzzo/src/agent/prompt.ts` (engine text: the same rule)
- Test: `apps/express-wadzzo/src/agent/tools/engine.test.ts`, `apps/express-wadzzo/src/agent/layer.test.ts`

- [ ] **Step 1:** tests: the change reply contains "asks the person the remaining questions"; the engine prompt matches `/one short line/i` and `/don't ask (them|the card's questions) yourself/i`.
- [ ] **Step 2:** FAIL. **Step 3:** write. **Step 4:** `pnpm exec vitest run` → PASS.

### Task 6: Docs, checks and the browser

**Files:**
- Modify: `docs/assistant/README.md` (a "Guided questions" section: what is asked, hints, Skip, the summary, progress in the browser only)

- [ ] **Step 1:** write the docs section.
- [ ] **Step 2:** `pnpm turbo run typecheck lint test --continue` → all successful; the db tests in packages/api green on a fresh test database.
- [ ] **Step 3:** browser (local brand without the Admin row, restored after): a store item (asks code, description with Skip, kind, uploads; summary; "Create and sign" up to the wallet window, then close it), a post (Skip the rest), a bio change (nothing to ask → summary), "Change something" on one answer, Back, and a too-long answer's message.
