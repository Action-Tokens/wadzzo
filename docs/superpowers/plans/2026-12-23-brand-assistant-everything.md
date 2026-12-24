# Brand assistant, part 2: everything from the chat — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every change a brand makes through a portal form can be made from the assistant's chat, on one editable card, including actions the wallet signs.

**Architecture:** Grow part 1's catalogue (`packages/api/src/brand/assistant/catalogue.ts`) to every brand form's change; make `run_action` cards editable from fields the server derives from the function's zod input; a built-in `update_hunt` card; wallet actions run on the card in the browser through the forms' own routines and report back.

**Tech Stack:** as part 1 (tRPC 11, zod 4 `z.toJSONSchema`, Prisma 7, React 19, LangChain tools on the task server, Vitest).

**Spec:** `docs/superpowers/specs/2026-12-23-brand-assistant-everything-design.md` (part 1: `docs/assistant/README.md`).

## Global Constraints

- Only the brand's own things: every catalogue entry with `takesIds: true` has a `CROSS_BRAND` row in `assistant/__tests__/cross-brand.db.test.ts`, refused for ownership (not for bad input) or returning nothing of brand B's.
- Never in the catalogue: `admin.*`, `auth.*`, `mcpTokens.*`, `aiSettings.saveKey|testKey|removeKey`, `wallet-balance` sends/swaps/payouts, fan-side actions (buy, like, follow, claim, join).
- The engine stays off for admins (`mayUseEngine`).
- Plain words on every card; no ids or raw JSON shown.
- Never commit a Claude Co-Authored-By trailer or any Claude attribution. Commit only when the owner asks; never push unless asked.
- Never run `prisma format`.
- DB tests use `HUNT_TEST_DATABASE_URL` (local only), reset with the part 1 command.

## Review Focus

1. A function the catalogue lists whose own ownership check is missing or admin-only-safe: brand A passes brand B's id and it works. Each `takesIds` row must prove refusal.
2. The card's edits slipping in keys the field list hid (an `id`, `creatorId`): the server must ignore edit keys that are not editable fields.
3. A wallet proposal reported done from the browser without the wallet step, or reported for another brand's action: `finishInBrowser` accepts only a pending `wallet: true` proposal whose conversation is the caller's brand.
4. Card fields for inputs zod can't describe (transforms, refinements, unions): shown read-only, never dropped from the input sent.
5. A hunt edit that changes a live hunt beyond what `liveChangeProblem` allows: the message must be the hunt rules' own words.

---

### Task 1: Card fields from a function's input

**Files:**
- Create: `packages/api/src/brand/assistant/fields.ts`, `packages/api/src/brand/assistant/__tests__/fields.test.ts`
- Modify: `packages/agent-contract/src/index.ts` (`CardField`; `run_action` gains `fields?: CardField[]`; `CatalogueRef` gains `wallet?: boolean`), `packages/api/src/brand/rest/agent-act.ts` (a change returns `fields`), `apps/express-wadzzo/src/agent/tools/engine.ts` (passes them to `run.propose`), tests in `agent-act.db.test.ts` and `engine.test.ts`.

**Interfaces:**
- Produces: `type CardField = { key: string; label: string; kind: "text" | "textarea" | "number" | "switch" | "choice" | "datetime" | "picture" | "summary"; options?: string[]; min?: number; max?: number; maxLength?: number; required: boolean }`; `cardFields(shape: object): CardField[]`.

- [ ] Step 1: test `cardFields` on a JSON Schema with: `id`/`assetId`/`creatorId` (hidden), `title` string maxLength 60 (text), `description` maxLength 2000 (textarea), `thumbnail` format uri (picture), `price` number min 0 (number), `limit` integer nullable (number, not required), `pinned` boolean (switch), `order` enum ["ORDERED","ANY"] (choice), `endDate` format date-time (datetime), `spots` array (summary). Labels in plain words ("priceUSD" → "Price USD").
- [ ] Step 2: run, expect FAIL (module missing). Step 3: implement. Step 4: PASS.
- [ ] Step 5: agent-act `run` of `fan.item.update` returns `change.fields` including `price` and `thumbnail`; engine tool puts them on the proposal (tests first, watch fail, then pass).

### Task 2: Editable `run_action` card, re-checked on confirm

**Files:**
- Create: `apps/brand/src/features/agent/cards/action-fields.tsx`
- Modify: `apps/brand/src/features/agent/cards/proposal-card.tsx` (run_action uses `ActionFields` when `fields` exist, else part 1's `InputRows`), `packages/agent-contract/src/index.ts` (`ActionEdits.input?: Record<string, unknown>`), `packages/api/src/brand/server/agent/actions.ts` (`runAction` merges only keys that are editable fields, then `checkInput`), `packages/api/src/brand/__tests__/agent-run-action.db.test.ts`.

**Interfaces:**
- Consumes: `CardField` (Task 1). Produces: `ActionFields({ fields, value, onChange, disabled })`.

- [ ] Step 1: db test: confirming a layer rename with `edits.input = { name: "Clinics" }` renames to "Clinics"; `edits.input = { id: <brand B's layer> }` is ignored (still brand A's layer); `edits.input = { name: "" }` keeps the card pending with the input problem's words.
- [ ] Step 2: FAIL; Step 3: implement merge + re-check; Step 4: PASS.
- [ ] Step 5: the card: text, textarea, number, switch, choice (buttons), datetime, picture (Dropzone, shown as a picture), summary (read-only line). Browser check on a store item price change.

### Task 3: Hunts from the chat

**Files:**
- Modify: contract (`update_hunt: { hunt: NamedRef; changes: { title?: string; clues?: { spot: number; clue: string }[]; endDate?: string } }`), `actions.ts` (`updateHunt`: loads with `hunts(db).get`, owner check, applies, `save`; live hunts keep `liveChangeProblem`'s words), task server `propose.ts` (`propose_hunt` gains mode `update` with `huntId` from a new read `find_hunts`), `proposal-card.tsx` (editable name, clues, end date), catalogue: `maps.hunt.submit`, `maps.hunt.end` (danger), `maps.hunt.duplicate`, `maps.hunt.delete` (danger), all `takesIds`.
- Test: `agent-create-hunt.db.test.ts` (update cases), `cross-brand.db.test.ts` rows, task server `hunt.test.ts`.

- [ ] Steps: tests first for each (brand B's hunt refused; a live hunt's title change refused with the rules' words; clue change saved), watch fail, implement, pass. Prompt: "Change / end / copy / delete a hunt" flows use find_hunts then a card.

### Task 4: Catalogue — map things

Entries (`change`, with `takesIds` where they take ids, `danger` for delete/archive): `maps.layer.create|update|delete`, `maps.template.create|update|duplicate|delete`, `maps.shape.update|archive|delete`, `maps.customMap.rename|publish|unpublish|revert|delete`, `maps.pin.updateLocationGroup|deleteLocationGroup|bulkDeleteLocationGroups|toggleAutoCollect|toggleHotspotActive|deleteHotspotDropGroup`, `tags.create|delete`, `homeArea.saveBrand`, `embeds.create|update|setEnabled|duplicate|delete`, `qr.createQRItem|updateQRItem|deleteQRItem|toggleQRItemStatus`. (Exact router paths from `appRouter._def.procedures`.)

- [ ] Step 1: a cross-brand row per `takesIds` entry; run, watch the new rows fail (not listed); Step 2: add entries; Step 3: every row refused for ownership. A function that is NOT refused: fix its ownership check in its router with a test, or leave it out and ledger it.

### Task 5: Catalogue — store, page, posts, bounties

Entries: `fan.item.update`, `fan.creator.updateCreatorProfile|updateVanityURL|createOrUpdateVanityURL|generateRedeemCode|updatePageAssetPrice`, `fan.membership.createMembership|editTierModal|deleteTier`, `fan.post.create|deletePost|deleteComment`, `events.deleteComment`, `bounty.Bounty.updateBounty|deleteBounty|makeBountyWinner|updateBountySubmissionStatus` (non-wallet ones only), `fan.notification.markAllRead|clearRead`.

- [ ] Same steps as Task 4. Profile pictures: `changeCreatorProfilePicture|changeCreatorCoverPicture` with a picture field.

### Task 6: Wallet actions signed on the card

**Files:**
- Create: `apps/brand/src/features/agent/cards/wallet-runners.ts` (`WALLET_RUNNERS: Record<string, (input) => Promise<{ ok: boolean; message: string; id?: string }>>` built from hooks, first `fan.item.create` → `useCreateItem`), `packages/api/src/brand/__tests__/agent-finish-in-browser.db.test.ts`
- Modify: catalogue (`wallet?: boolean`; `fan.item.create` wallet), `agent-act.ts` (a wallet change is checked and proposed, never run), `routers/agent.ts` (`finishInBrowser({ actionId, ok, message, id? })`: only a pending run_action with `wallet: true`, conversation of the caller's brand, caller `mayUseEngine`), `proposal-card.tsx` (wallet card: Create → runner → steps "Creating… / Sign in your wallet… / Confirming…" → `finishInBrowser`).

- [ ] Step 1: db tests: a pending wallet proposal of brand A finished by A → done with the message; by B → refused; a non-wallet proposal → refused; already done → refused. Watch fail, implement, pass.
- [ ] Step 2: browser: "Make a store item called Test cap for 5" → card → Create → wallet sign window. (Sign only with the owner present; cancel otherwise.)
- [ ] Step 3: bounty create and gift: add runners when their form routine is a hook like `useCreateItem`; else ledger as later.

### Task 7: The assistant uses cards, not pages

- [ ] Prompt (`apps/express-wadzzo/src/agent/prompt.ts`): for any change, find_actions first; if a card exists, ask what's missing with ask_user options, then the card; open_page only when find_actions has nothing. Starter questions per page (`assistant/suggestions.ts`) name changes too ("Change a store item's price", "End a hunt"). Tests: suggestions test updated.

### Task 8: Browser test of every area, docs

- [ ] With the owner's yes: remove the local test account's Admin row (local DB only), walk each area once (hunt edit/end/copy/delete, layer, template, QR, store item update, store item create to the sign window, post, profile), put the Admin row back.
- [ ] `docs/assistant/README.md`: the field cards, wallet cards, the full list, how to add one.
- [ ] `pnpm turbo run typecheck lint test --continue` and the db tests: all green.
