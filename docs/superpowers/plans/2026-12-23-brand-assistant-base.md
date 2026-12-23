# Brand assistant, part 1 (the base) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One assistant on every brand page that knows the layer the brand is in, starts from three big buttons, can ask "tap the map", and can find and use the brand's own portal functions (reads at once, changes by confirm card).

**Architecture:** The agent keeps running on the task server (`apps/express-wadzzo/src/agent`). A new
catalogue of allowed portal functions lives next to the routers (`packages/api/src/brand/assistant/`);
the task server reaches it through one private brand-app route (`POST /api/agent/act`, shared secret,
checked against the running job), which finds functions and runs reads as the person. Changes become a
new proposal kind `run_action`, carried out by `agent.confirm` in the brand app (and so by MCP
`confirm_proposal`). The UI mounts the same chat panel on every portal page.

**Tech Stack:** Next 16, tRPC 11 (`createCallerFactory`), zod 4 (`z.toJSONSchema`), Prisma 7, LangChain tools (task server), zustand, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-23-brand-assistant-design.md` (read "Calls made after the builder check").

## Global Constraints

- Brand data only; every portal call runs as the person chatting, with the pages' own checks.
- The engine is offered only when the person chatting is the brand itself (`conversation.userId === creatorId`) and is not an admin or super-admin (`isAdmin` in `packages/api/src/brand/access.ts`).
- No change without a confirm card; danger (delete / spend / end) gets a red confirm.
- No wallet-signed function in the part 1 catalogue; never listed: payout/storage wallet, deleting the brand, AI provider keys, MCP tokens, membership payments, notifications to all fans.
- The AI never sees fan identity: fields named like name/email/username/phone/wallet/publicKey/address-of-wallet are removed; values that look like an email or a Stellar key (`G` + 55 base32 chars) are masked as `[hidden]`.
- Contract types only in `@wadzzo/agent-contract`; old chats (old proposal and block kinds) still render.
- MCP tools keep working; `run_action` proposals are confirmable through `confirm_proposal`.
- Copy: plain, short; the three buttons are exactly "📍 Drop pins" / "Put collectibles on the map", "⭕ Make a hotspot" / "An area that drops pins again and again", "🧩 Make a hunt" / "Spots fans find to finish a puzzle"; buttons at least 56 px tall.
- Never `prisma format`; never commit Claude attribution; commit or push only when the owner asks (the plan's commit steps are skipped unless asked: leave changes in the working tree).
- New env: `AGENT_ACTION_SECRET` (brand apps and task server, same value, ≥ 32 chars); task server `AGENT_ACTION_URL` (optional override of the platform's `brandUrl`, for local dev).

## Review Focus

1. A job that has finished, belongs to another platform, or whose conversation is an admin's, is used to call `/api/agent/act` → refused (403), nothing runs. (Task 4 tests.)
2. The AI asks `run_action` with a change id but the person isn't allowed the engine (admin) → no proposal, a plain refusal. (Task 6 test.)
3. A read returns a fan's email or wallet key nested deep inside arrays → masked before the AI or card sees it. (Task 2 test.)
4. The layer is deleted while the chat still has it as "Working in" → the assistant treats it as Regular, no crash. (Task 7 test.)
5. "Tap the map" pressed on a non-map page → the map opens with the chat still open and the pick still waiting; a tap answers it once, not twice. (Task 10 test on the picking store.)

---

### Task 1: Contract additions

**Files:**
- Modify: `packages/agent-contract/src/index.ts`
- Modify: `packages/agent-contract/package.json` (add `"test": "vitest run --passWithNoTests"` and the vitest dev dependencies, copied from `packages/geo/package.json`)
- Test: `packages/agent-contract/src/index.test.ts` (create)

**Interfaces:**
- Produces:
  - `AgentBlock` gains `{ kind: "pick_on_map"; id: string; question: string; max: number; answered?: { lat: number; lng: number }[] }` and `{ kind: "open_page"; id: string; label: string; href: string; note?: string }`.
  - `ProposedAction` gains `{ type: "run_action"; action: CatalogueRef; input: unknown }` where `CatalogueRef = { id: string; title: string; danger: boolean }`.
  - `AgentRunPayload` gains `page?: string` (pathname), `layerId?: string | null` (null = Regular), `engine?: boolean`, `walletType?: string`.
  - `AssistantPage = "map" | "store" | "posts" | "events" | "reports" | "redeem" | "ai" | "settings" | "other"` and `pageArea(pathname: string): AssistantPage`.
  - `isInternalHref(href: string): boolean` (true only for paths starting with a single `/`, no `//`, no scheme).

- [ ] **Step 1: Failing tests** — `pageArea("/pins")` → `"map"`, `pageArea("/pins/manage")` → `"map"`, `pageArea("/stores/abc")` → `"store"`, `pageArea("/posts/new")` → `"posts"`, `pageArea("/events")` → `"events"`, `pageArea("/reports/1")` → `"reports"`, `pageArea("/redeem")` → `"redeem"`, `pageArea("/ai")` → `"ai"`, `pageArea("/settings")` → `"settings"`, `pageArea("/gifts")` → `"other"`; `isInternalHref("/stores")` true, `isInternalHref("//evil.com")` false, `isInternalHref("https://x")` false, `isInternalHref("javascript:alert(1)")` false.
- [ ] **Step 2: Run** `pnpm --filter @wadzzo/agent-contract exec vitest run` — Expected: FAIL (not exported).
- [ ] **Step 3: Implement** the types and the two functions.
- [ ] **Step 4: Run** again — Expected: PASS; `pnpm --filter @wadzzo/brand exec tsc --noEmit` and `pnpm --filter @wadzzo/express exec tsc --noEmit` still pass (switches over `AgentBlock`/`ProposedAction` may need a `default` that renders nothing for now).

### Task 2: Catalogue, search and privacy filter (pure)

**Files:**
- Create: `packages/api/src/brand/assistant/catalogue.ts`, `find.ts`, `privacy.ts`
- Test: `packages/api/src/brand/assistant/__tests__/catalogue.test.ts`, `find.test.ts`, `privacy.test.ts`

**Interfaces:**
- Produces:
  - `type CatalogueEntry = { id: string /* tRPC path, e.g. "fan.asset.myAssets" */; kind: "read" | "change"; title: string /* "List your store items" */; area: AssistantPage; words: string[] /* synonyms */; danger?: boolean; takesIds?: boolean; page?: string /* portal path doing the same */ }`
  - `CATALOGUE: readonly CatalogueEntry[]`; `entry(id: string): CatalogueEntry | undefined`
  - `findActions(what: string, area?: AssistantPage, limit = 8): CatalogueEntry[]` (score: word hits in title + words, +1 when `area` matches; ties keep catalogue order)
  - `hideFanIdentity(value: unknown): unknown` and `trimLists(value: unknown, max = 50): unknown` (arrays longer than `max` become the first `max` items plus `{ more: n }`)

- [ ] **Step 1: Failing tests**
  - catalogue.test: every `id` resolves to a procedure in `appRouter._def.procedures` whose `_def.type` is `"query"` for `kind: "read"` and `"mutation"` for `"change"`; no `id` starts with `admin.`, `auth.`, `mcpTokens.`, `aiSettings.`, `wallet.`, `walletBalance.` mutations, or `agent.`; ids are unique; every entry has a non-empty `title` and `words`; at least one read in each area `store`, `posts`, `events`, `reports`, `redeem`, `ai`, `map`.
  - find.test: `findActions("store items")[0].area === "store"`; `findActions("ai credits")` contains an entry with area `"ai"`; `findActions("zzz")` → `[]`; `findActions("items", "store").length <= 8`.
  - privacy.test: `hideFanIdentity({ users: [{ name: "Ann", email: "a@b.co", collected: 3 }] })` → `{ users: [{ collected: 3 }] }`; a string value `"pay GA7QYNF7SOWQ3GLR2BGMZEHXAVIRZA4KVWLTJJFC7MGXUA74P7UJVSGZ now"` → `"pay [hidden] now"`; `"mail me at x@y.org"` → `"mail me at [hidden]"`; nested arrays and objects are walked; numbers, booleans and null unchanged; `trimLists(Array(60).fill(1))` → 50 items + `{ more: 10 }`.
- [ ] **Step 2: Run** `pnpm --filter @wadzzo/api exec vitest run src/brand/assistant` — Expected: FAIL.
- [ ] **Step 3: Implement.** Fill the catalogue by reading the routers: for each area of the spec ("pins, hotspots, hunts, layers, events, announcements, store and items, redeem, gifts (reads only), posts, bounties, reports, AI usage and credits, wallet balance (read), membership (read), templates, pin shapes, embeds, settings (read)"), list its reads that act only on the session's brand (no record ids in input: `takesIds` unset), and the spec's part-1 changes (store item name/price/description, post edit, layer rename) with `takesIds: true`. Leave out anything wallet-signed or on the never-list. `hideFanIdentity` removes these keys anywhere (case-insensitive, exact key): `email, name, username, userName, displayName, firstName, lastName, phone, phoneNumber, wallet, walletAddress, publicKey, pubkey, address`, **except** in an object that also has `lat`/`lng` (a place keeps its `name`/`address`), a `code` or `issuer` (an item keeps its `name`), or a `title` (a brand-made thing keeps its `name`); then masks email-like and Stellar-key-like strings everywhere.
- [ ] **Step 4: Run** — Expected: PASS.

### Task 3: Run a catalogue function as the person, and the cross-brand test

**Files:**
- Create: `packages/api/src/brand/assistant/run.ts`
- Test: `packages/api/src/brand/assistant/__tests__/cross-brand.db.test.ts` (uses `HUNT_TEST_DATABASE_URL`, skipped without it, like `hunts.db.test.ts`)

**Interfaces:**
- Consumes: `entry`, `hideFanIdentity`, `trimLists` (Task 2).
- Produces:
  - `assistantSession(db, userId: string, walletType?: string): Promise<Session | null>` (same shape as `mcpSession`).
  - `mayUseEngine(db, { userId, creatorId }): Promise<boolean>` — `userId === creatorId` and the user is not an admin/super-admin.
  - `runCatalogue(ctx: TrpcContext, id: string, input: unknown, opts: { allowChange: boolean }): Promise<{ data: unknown } >` — throws `AppError(VALIDATION_FAILED)` for an unknown id, a change when `!allowChange`, or input failing the procedure's schema; returns `{ data: trimLists(hideFanIdentity(result)) }`.
  - `inputShape(id: string): object` — JSON Schema of the procedure's input (`z.toJSONSchema`, `unrepresentable: "any"`), with `description`s kept and `$schema` removed; `{}` when it takes none.

- [ ] **Step 1: Failing tests** — seed brands A and B (users + creators) and, for each catalogue entry with `takesIds`, a record of B's (item, post, layer). Table `CROSS_BRAND: Record<string, (b: Seed) => unknown>` gives B's input per id. Tests: (1) every `takesIds` entry has a `CROSS_BRAND` row (structural); (2) for each row, `runCatalogue(ctxAsA, id, input, { allowChange: true })` rejects or returns data with no B record; B's record is unchanged after; (3) `runCatalogue(ctxAsA, "<a change id>", …, { allowChange: false })` rejects; (4) `mayUseEngine` → true for A on A, false for an admin user on A, false for A on B.
- [ ] **Step 2: Run** (reset the test DB as in `docs/hunts/README.md` Tests, then) `HUNT_TEST_DATABASE_URL=$T pnpm --filter @wadzzo/api exec vitest run src/brand/assistant/__tests__/cross-brand.db.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** with `createCallerFactory(appRouter)(ctx)` and walking the path (`caller.fan.asset.myAssets(input)`); input checked by the procedure itself. **A function that fails (2) is removed from the catalogue** with a `// Left out: lets brand A … (docs/superpowers/specs/2026-12-23-brand-assistant-design.md)` comment, not fixed.
- [ ] **Step 4: Run** — Expected: PASS; also `pnpm --filter @wadzzo/api exec vitest run src/brand/assistant`.

### Task 4: The private route the task server calls

**Files:**
- Create: `packages/api/src/brand/rest/agent-act.ts`, `apps/brand/src/app/api/agent/act/route.ts` (thin re-export, like `api/mcp/route.ts`)
- Modify: `packages/api/src/env.ts` (add optional `AGENT_ACTION_SECRET`, min 32), the brand app's env example/docs
- Test: `packages/api/src/brand/__tests__/agent-act.db.test.ts`

**Interfaces:**
- Consumes: Task 2/3 functions.
- Produces: `POST /api/agent/act`, headers `Authorization: Bearer <AGENT_ACTION_SECRET>`; body `{ jobId: string; op: "find"; what: string } | { jobId; op: "shape"; id } | { jobId; op: "run"; id; input }`. Replies: find → `{ actions: { id, kind, title, danger, page? }[] }`; shape → `{ input: object }`; run → `{ data }` for a read, `{ change: { id, title, danger } }` for a change (validated, not run); errors → `{ error: string }` with 400/403/404.
- Checks, in order: secret (timing-safe; missing env → 503); job exists, `type === "agent_run"`, status running; its conversation's `platformId` equals this app's platform; `mayUseEngine` for the conversation's `userId`/`creatorId`; then the op.

- [ ] **Step 1: Failing tests** (call the exported handler with `Request`s): wrong secret → 401; finished job → 403; other platform → 403; admin's conversation → 403; `find` "store items" → 200 with a store entry; `run` of a read → 200 `{ data }`; `run` of a change → 200 `{ change }` and the record unchanged; bad input → 400.
- [ ] **Step 2: Run** the db test — Expected: FAIL.
- [ ] **Step 3: Implement.** Use `assistantSession(db, conversation.userId, payload.walletType)`.
- [ ] **Step 4: Run** — Expected: PASS.

### Task 5: Confirming a `run_action`

**Files:**
- Modify: `packages/api/src/brand/server/agent/actions.ts`, `packages/api/src/brand/routers/agent.ts` (pass `ctx` to the action runner if it doesn't have it)
- Test: `packages/api/src/brand/__tests__/agent-actions.test.ts` (add cases)

**Interfaces:**
- Consumes: `runCatalogue`, `mayUseEngine`.
- Produces: confirming `{ type: "run_action" }` re-checks `mayUseEngine(ctx.session.user.id, brand)` and `entry(id).kind === "change"`, then `runCatalogue(ctx, id, input, { allowChange: true })`; the result message is `"Done: <title>"`.

- [ ] **Step 1: Failing tests:** confirm as the brand runs it (the record changes); confirm by an admin acting for the brand → refused, record unchanged; an id no longer in the catalogue → refused with "This action isn't available any more."
- [ ] **Step 2–4:** run (FAIL) → implement → run (PASS) with `pnpm --filter @wadzzo/api exec vitest run src/brand/__tests__/agent-actions.test.ts`.

### Task 6: Engine tools on the task server

**Files:**
- Create: `apps/express-wadzzo/src/agent/tools/engine.ts`, `apps/express-wadzzo/src/agent/act-client.ts`
- Modify: `apps/express-wadzzo/src/lib/env.ts` (`AGENT_ACTION_SECRET`, `AGENT_ACTION_URL`), `tools/index.ts`, `agent.ts` (offer the engine tools only when `payload.engine`), `run.ts` (`Run` gains `payload` fields it needs)
- Test: `apps/express-wadzzo/src/agent/tools/engine.test.ts`

**Interfaces:**
- Consumes: the route (Task 4), `run.propose`.
- Produces: `actClient(run): { find(what), shape(id), run(id, input) }` (base URL `AGENT_ACTION_URL ?? platform.brandUrl`, from the `Platform` row by `payload.platformId`); tools `find_actions({ what })` → model gets the list plus each one's input shape (shape fetched for the top 3), and `run_action({ id, input })` → read: model gets `data`, detail "Looked it up"; change: `run.propose({ type: "run_action", action: { id, title, danger }, input }, title)`.

- [ ] **Step 1: Failing tests** (fetch mocked): `find_actions` posts `{ jobId, op: "find", what }` with the Bearer secret; `run_action` read returns `data` to the model; change creates exactly one proposal and runs nothing; a 403 reply becomes the model text "You can't use that here; say which portal page does it." and no proposal; the tools aren't in the tool list when `payload.engine` is false.
- [ ] **Step 2–4:** `pnpm --filter @wadzzo/express exec vitest run src/agent/tools/engine.test.ts` FAIL → implement → PASS.

### Task 7: Layer and page awareness

**Files:**
- Modify: `packages/api/src/brand/routers/agent.ts` (`send` input gains `page`, `layerId`; payload gets `page`, `layerId`, `engine: await mayUseEngine(...)`, `walletType: ctx.session.user.walletType`; `overview` input gains `page` and returns page-aware `suggestions`), `apps/express-wadzzo/src/agent/context.ts` (layer: name, icon and counts of pins/hotspots/hunts in it, or Regular; a layer id that no longer exists or isn't the brand's → Regular), `prompt.ts` (a "Where you are" section: page area and layer; rules: lists stay in the layer unless "all layers"; a named layer guides searches; Regular → ask what kind of places), `tools/brand.ts` + `tools/scope.ts` (`find_pins`, `find_hotspots` take `allLayers?: boolean`, default filter to the run's layer: `layerId` equal, or `null` for Regular)
- Test: `apps/express-wadzzo/src/agent/context.test.ts` (or the existing context tests), `packages/api/src/brand/__tests__/agent-access.test.ts` (send stores the new payload fields)

- [ ] **Step 1: Failing tests:** prompt for layer "Hospitals" contains `Hospitals` and "stay in this layer"; deleted layer id → context says Regular; `find_pins` without `allLayers` passes the layer filter to the query, with `allLayers: true` none; `send` as the brand stores `engine: true`, as an admin acting for it `engine: false`; suggestions for `page: "/stores"` include an item question.
- [ ] **Step 2–4:** FAIL → implement → PASS.

### Task 8: Guided flows: "tap the map" and "open page"

**Files:**
- Modify: `apps/express-wadzzo/src/agent/tools/ui.ts` (tools `ask_map_tap({ question, max: 1..25 })` → adds a `pick_on_map` block and ends the run like `ask_user`; `open_page({ label, href, note? })` → adds an `open_page` block, refuses a non-internal `href`), `prompt.ts` (rules for the three starts, below)
- Test: `apps/express-wadzzo/src/agent/tools/ui.test.ts`

Prompt rules (exact intent): when the person's message is "I want to drop pins." / "I want to make a hotspot." / "I want to make a hunt.", lead one question at a time with `ask_user` choices; use `ask_map_tap` whenever a place is needed; for a hunt, collect 2–25 spots with `ask_map_tap` (max = spots wanted) then call `open_page` with label "Open the hunt maker" and href `/pins?hunt=new` (the hunt maker itself comes in part 2); for anything wallet-signed or not in the catalogue, `open_page` to the page that does it.

- [ ] **Step 1: Failing tests:** `ask_map_tap` adds one `pick_on_map` block with `max` clamped to 1..25 and sets `run.asked`; `open_page` with `https://x` throws "Only portal pages"; with `/stores` adds the block.
- [ ] **Step 2–4:** FAIL → implement → PASS.

### Task 9: The assistant on every page

**Files:**
- Modify: `apps/brand/src/components/shell/portal-shell.tsx` (mount `<AgentChat placement="page" />` unless the path is `/pins` or `/admin/maps`, where `map-view.tsx` mounts it), `apps/brand/src/features/agent/agent-chat.tsx` (prop `placement: "map" | "page"`: `"page"` uses `fixed` instead of `absolute`; button label "Ask" with ✦ on pages, "Ask the map" on the map; title "Assistant"), `use-agent-chat.ts` (send `page: usePathname()` and `layerId: useSelectedLayer.getState().id`; `overview` gets `page`)
- Test: `apps/brand/src/features/agent/placement.test.ts` for `chatPlacement(pathname): "map" | "page" | null` (null = the map view mounts its own): `/pins` → null, `/admin/maps` → null, `/stores` → "page", `/pins/manage` → "page", `/onboarding` → null (no assistant during onboarding).

- [ ] **Step 1–4:** test FAIL → implement `chatPlacement` in `features/agent/placement.ts` and use it in the shell → PASS; brand `tsc` clean.

### Task 10: The panel's new parts

**Files:**
- Create: `apps/brand/src/features/agent/working-in.tsx` (chip), `cards/pick-on-map-card.tsx`, `cards/open-page-card.tsx`, `features/agent/map-pick.ts` (zustand store)
- Modify: `agent-chat.tsx` (chip under the title; `Welcome` shows the three buttons from Global Constraints, then 2–3 page suggestions), `message-list.tsx` (render the two new blocks; a quiet line "Now working in <layer>" when the layer changed since the last message), `cards/proposal-card.tsx` (`run_action` card: title, JSON-free summary of `input` as label/value rows, red confirm when `danger`; the layer note also for Regular: "These pins go in Regular drops"), `features/pins/map-view.tsx` (while `mapPick.active`, a map click adds a point to the pick instead of opening a new-pin card; points show as numbered markers)
- Test: `apps/brand/src/features/agent/map-pick.test.ts`

**Interfaces:**
- Produces: `useMapPick` store `{ active: { blockId: string; max: number } | null; points: { lat: number; lng: number }[]; start(blockId, max); add(point); undo(); finish(): { lat; lng }[] /* clears */; cancel() }`. `add` ignores points beyond `max`; `finish` on an empty pick returns `[]` and the card keeps waiting. The card's **Use this** sends `chat.send("Picked: " + points as "lat,lng" joined by "; ", { answer: { messageId, blockId, labels } })`, so it is answered once (`answered` set). On a non-map page, **Tap the map** calls `start` then `router.push("/pins")`; the chat stays open (`wadzzo.agent.open`).

- [ ] **Step 1: Failing tests:** `start("b", 2)`, add 3 points → 2 kept; `undo` removes the last; `finish` returns them and clears `active`; a second `finish` returns `[]`; `cancel` clears.
- [ ] **Step 2–4:** FAIL → implement the store and UI → PASS; brand `tsc` and `eslint` on the changed files clean.
- [ ] **Step 5: Browser check** (brand dev server): open Ask on `/stores` → panel shows chip and three buttons; on `/pins` pick a layer → chip follows; press 🧩 Make a hunt → guided question; a `pick_on_map` card on `/stores` → map opens, tap twice, **Use this** answers; ask "how many AI credits do I have left?" and "list my store items" → answered from data (needs `AGENT_ACTION_SECRET` set locally in both apps and the task server running).

### Task 11: Docs

**Files:**
- Create: `docs/assistant/README.md` (what the assistant does, the engine, the catalogue rules, privacy, env vars, how to add a function: entry + cross-brand row)
- Modify: `docs/MCP.md` (run_action proposals), `docs/layers/README.md` (the assistant follows the picked layer), `docs/ai/README.md` (link)

- [ ] **Step 1:** write them; **Step 2:** `pnpm turbo run typecheck lint test --continue` — Expected: all green; the db tests with `HUNT_TEST_DATABASE_URL` set — Expected: PASS.
