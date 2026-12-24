# Admins act for a brand — implementation plan

**Goal:** an admin acting for brand B (Admin › All maps) can do everything B can in the map and the
chat; B's new store items made by an admin are paid for by the platform.

**Spec:** `docs/superpowers/specs/2026-12-24-admin-acts-for-brand-design.md`

## Global constraints

- Never add Claude attribution to commits; commit only when the owner asks.
- Never run `prisma format`. Prettier only on changed files.
- Admin scope: `canAdminPlatform(admin, brandPlatform)` (root admins: every platform).
- A brand account that is itself an admin is never run as (it would carry admin powers).

## Review focus

1. An admin of platform X acting for a brand of platform Y (not root): refused everywhere.
2. A non-admin passing another brand's `creatorId`: refused (unchanged `resolveActingBrand`).
3. Running as B must never carry the admin's session (admin-only bypasses in the routers).
4. The platform-paid item: B's own asset/issuer/storage, mother account pays, nothing from B.
5. The admin's own brand (admin chatting for itself) keeps the engine off, as today.

---

### Task 1: The chat's brand functions for admins, run as the brand

Files: `packages/api/src/brand/assistant/run.ts`, `rest/agent-act.ts`,
`server/agent/actions.ts` (`runAction`), `routers/agent.ts`; test
`assistant/__tests__/admin-engine.db.test.ts`.

- `mayUseEngine(db, { userId, creatorId })`: false when the brand account `creatorId` is an
  admin; true when `userId === creatorId`; true when `userId` is an admin whose
  `canAdminPlatform` covers B's platform; else false.
- `engineSession(db, conversation, walletType)`: `assistantSession(db, creatorId, …)` — runs as
  the brand; the wallet type only when the brand itself chats (else `none`).
- `agent-act` reads run with `engineSession`; `runAction` (confirm) runs with a ctx whose session
  is `engineSession`.
- Tests: admin of B's platform → read returns B's data, a confirmed change changes B (not the
  admin's brand); admin of another platform → refused; the admin's own brand → refused; brand
  that is an admin account → refused; brand itself → unchanged.

### Task 2: Audit Log for changes an admin makes for a brand

`routers/agent.ts` (`confirm`): after a done action, when `ctx.session.user.id !== B`,
`logAudit(ctx, { action: "assistant.<type or catalogue id>", entityType: "Creator", entityId: B,
targetPlatformId: B's platform, meta: { conversationId, actionId, result id } })`.
Test in `admin-engine.db.test.ts`: one row, actor = admin; none when the brand confirms itself.

### Task 3: A new store item for B, paid by the platform

`server/stellar/creator-items.ts`: `createItemPaidByPlatform(ctx asBrand, input)` builds the same
operations with the mother account (`MOTHER_SECRET`) as the transaction source (funds the issuer,
the storage reserve and the fee), signs with mother + B's issuer + B's storage, submits, and
confirms (`confirmCreateItem`). Shared operation-building with `createItem` (no copy).
`runAction`: a `wallet` entry confirmed by an admin acting for B runs it on the server
(`fan.item.create` → `createItemPaidByPlatform`); the brand itself keeps the browser flow.
UI (`proposal-card.tsx`): when acting for another brand, a wallet card confirms like any other.
Tests: mock-free unit test of the operation builder (source = mother, B's issuer/storage, amounts);
db test: admin path calls the platform-paid builder and never `signXdrForCustodialUser`.

### Task 4: Hunts for B on the admin map

- `map-view.tsx`: Hunt button when acting for B; `HuntsCard`/`HuntMaker` get B (a small
  `ActingBrandContext`); the list uses `{ creatorId: B }`; a new hunt saves with `creatorId: B`.
- Reward items: `maps.hunt.rewardItems({ creatorId })` (`resolveActingBrand`) → B's shop items;
  used by the maker's Reward step and the chat hunt card. "Upload new" for an admin makes B's item
  with the platform-paid route (`fan.item.createForBrand`, admin only).
- Puzzle pieces fall back to B's picture, not the admin's.
- Tests: `rewardItems` returns B's items to an admin of B's platform, refuses others.

### Task 5: A tidier chat for an admin

- Payload `actingFor: { name } | undefined` when an admin acts for B; the prompt says so: no
  `open_page` (those pages are the admin's own), never write tool names in replies.
- Worker: `open_page` not offered when `actingFor` is set. Test in the worker's prompt/tools tests.

### Task 6: Pin names

`propose_pins` takes `names?: Record<key, string>` ("a pin called X at <place>": the person's
name for that place); the card shows it. Prompt line. Worker test.

### Task 7: Docs, full checks, browser walk

`docs/assistant/README.md` (admins section), `docs/layers/README.md`; full
`pnpm turbo run typecheck lint test --continue` and all db tests; browser: as admin for Clinton
County — list store items, change the profile bio, make a store item (platform pays), a hunt with
a Clinton item reward; Audit Log shows the admin.
