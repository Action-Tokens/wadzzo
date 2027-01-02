# Brand assistant

The chat in the brand portal ("Ask" on every brand page, "Ask the map" on Pins › Map). It helps one
brand with its own things: dropping pins, hotspots and hunts on the map, and (for the brand itself)
its store, posts, events, redeems, AI credits, layers and more. Nothing changes until the brand
presses a button on a card.

Design: `docs/superpowers/specs/2026-12-23-brand-assistant-design.md` (part 1, the base).

## What the brand sees

- **Where:** a floating button on every brand page (`features/agent/placement.ts`: not on
  onboarding, admin pages or the full-screen map editor). On `/pins` and `/admin/maps` the map
  mounts its own, so results show on the map.
- **Start:** three big buttons — 📍 Drop pins, ⭕ Make a hotspot, 🧩 Make a hunt — then a few
  starter questions for the page (`assistant/suggestions.ts`). Each button sends a sentence and
  the assistant leads, one question at a time, always as a card.
- **Working in:** a chip under the title shows the picked layer, or Regular drops. New pins,
  hotspots and hunts go there; lists stay in it unless the brand says "all layers". A line "Now
  working in …" appears when the layer changed since the last message.
- **Tap the map:** a card asks the brand to tap places (`pick_on_map`). On another page it opens
  the map. While picking, the map shows a small bar: n of max, Use this, Undo, Cancel. The taps
  are numbered on the map. The answer is saved on the card; the AI's history note carries the
  points.
- **Open a page:** a big button to a portal page (`open_page`), for anything done there (wallet
  signing, or not in the catalogue). Only the portal's own paths (`isInternalHref`).
- **Hunts (for now):** the brand picks how many spots, taps the start and each spot, then "Open the
  hunt maker" opens a new hunt with them placed (`hunt-handoff.ts`). To be replaced by a hunt card
  inside the chat (owner's decision, 2026-12-23).

## The brand's portal functions (the "engine")

The task server can't load the portal's API, so it asks the brand app:
`POST /api/agent/act` (`packages/api/src/brand/rest/agent-act.ts`) with
`Authorization: Bearer AGENT_ACTION_SECRET` and the running job's id. The route checks, in order:
the secret; the job is a running `agent_run`; its conversation is on this app's platform; the
person chatting is the brand itself, or an admin of the brand's platform (`mayUseEngine`, see
"Admins acting for a brand"). Functions always run as the brand (`engineSession`). Then:

- `find` — functions matching plain words (`assistant/find.ts`), best first, the page's area
  breaking ties;
- `shape` — a function's input as JSON Schema;
- `run` — a read runs as the brand and returns its data; a change is only checked and comes back
  as `{ change, fields }`. The task server turns it into a `run_action` proposal card; it runs when
  the brand confirms (`agent.confirm` → `executeAction` → `runCatalogue(…, { allowChange: true })`,
  re-checking that the person is the brand itself).

### The card's boxes (`assistant/fields.ts`)

`cardFields` makes the card's boxes from the function's own zod input (as JSON Schema), so the
rules match the portal's form: ids, `creatorId` and anything ending in `Id` are hidden; text over
300 characters is a long-text box; numbers, yes/no, choices, colours and dates get their own box;
lists and nested values are shown, not edited. A function that takes one bare value (a post's id,
a picture's address) gets one box named by the entry's `value` (`{ label, picture?, hidden? }`;
`hidden` for an id: no box). An entry's `skip` leaves out keys the function ignores (the profile
change's `profileUrl`: it saves only the name and bio). An entry's `startFrom` reads what's there now, for a function that
writes every key it takes: the card starts from it, and the AI's empty keys don't count (a rename
keeps the bio). Date text is turned into dates where a function wants a plain `z.date()`
(`withDates` in `assistant/run.ts`), for both the check and the run.

Every file is uploaded on the card, never typed:

- **picture**: a web address (or text ending in `Url`) named image, thumbnail, cover, logo,
  picture, avatar, photo, banner or icon, and any text named image, thumbnail, cover, photo or
  picture (a pin's `image`). Also a bare value with `value.picture` (profile and cover pictures).
- **media**: `media`/`mediaUrl` takes the file its `mediaType` box says (picture, video, music,
  3D model); `model`/`modelUrl` takes a 3D model (`fileType: "THREE_D"`).
- **medias**: a list of `{ url, type }` (a post's or bounty's attachments): several pictures,
  videos or music files.

The AI never fills these: the brand app drops any address not in our own storage
(`keepOwnPictures`, so a made-up placeholder never reaches the card), checks the rest with a
stand-in picture (`withPictureStandIns`), and returns the cleaned `input`, which the task server
puts on the card. The card's button stays off, with "Still to do: Add …", until every required
box is filled (`missingFields`). Addresses deeper in the input (a template's `data.image`, which has
no box) are removed the same way, at any depth (`dropMadeUpFiles`); if the function then needs
one, the AI is told the brand uploads it on the portal page first.

A wallet card locks from "Create and sign" until the chat has saved the result. Once the item is
made, the result waits in the browser (`signedKey`, kept across a reload) until it is saved:
pressing again ("Save to the chat") only saves it, and never makes the item twice
(`afterSigning`).

On confirm the card sends `edits.input`; the server keeps only the editable keys (never which
thing it is, or whose), checks the input again, and a wrong input keeps the card open with the
reason (`runAction` in `server/agent/actions.ts`). The browser side is
`apps/brand/src/features/agent/cards/action-fields.tsx`.

### Guided questions (`apps/brand/src/features/agent/cards/guided*.ts*`)

A portal change with boxes is not shown as a form: the chat asks its questions one at a time, in
place of the typing box (`GuidedDock`), and the asked ones stay in the chat as bubbles
(`GuidedTranscript`). The AI calls `run_action` with only what the brand said and replies with one
short line ("Got it: Test cap, $5. A few questions."); it never asks the boxes itself.

- **What is asked** (`guidedQuestions`): every box but `summary`, in the function's order, that
  is empty or breaks its rules (too long, out of range, not one of the choices).
- **Help line** (`hintText`): Required or Optional, and what is allowed ("1–12 characters",
  "a number from 0 to 100", "PNG, JPG, WEBP or GIF"); text boxes count characters as you type.
- **Answers** (`readAnswer`): checked at once, in plain words ("That's 95 characters: up to 80,
  please."). A tap answers a choice or yes/no; a finished upload answers a picture.
- **Buttons**: Back; Skip on optional questions; Skip the rest when only optional ones are left
  (`canSkipRest`); Cancel; "Ask the assistant something instead" brings the typing box back.
- **Summary**: when every question is answered or skipped, the card shows each box's value with
  Change (asks that one again, then back to the summary) and the confirm button as before.
- Progress lives in the browser only (`useGuided`, keyed by the proposal): a reload asks again
  from the AI's values. Nothing is saved before the summary's button.
- Two changes in one answer: the first unfinished one is asked first (`guidedProposal`). A
  change stays reachable after the brand asks something else ("Back to the questions"), and
  after a reload; a question card in the newest answer comes first.
- A box the AI filled and the brand emptied is sent as null; the portal leaves it out where the
  function doesn't take null (`withEdits`; the wallet path: `walletInput`). Numbers follow the
  function's rules: whole numbers, and "above 0" (`integer`, `minExclusive`).
- The brand app's check of a proposed change leaves problems with the card's boxes to the
  questions (`checkInput(id, input, boxes)`); the full check runs again on confirm. The AI is
  told whether anything is left to ask, so it doesn't promise questions when there are none.
- A box that may be empty but must be sent (`nullable`, e.g. a store item's limit) is sent as
  null when skipped (`sendable`). File boxes are named for the file ("Media", not "Media url"),
  and the questions use small upload buttons.

### Wallet cards

An entry marked `wallet: true` (first `fan.item.create`) is never run by the server
(`agent.confirm` refuses it). The card runs it in the brand's browser with the form's own routine
(`WALLET_RUNNERS` via `useWalletRunners` in `cards/wallet-runners.ts`; the store item uses
`useCreateItem`: create → the wallet signs → confirm), showing "Creating… / Sign in your
wallet… / Confirming…", then reports with `agent.finishInBrowser`. That only finishes a pending
proposal of the caller's own brand, by the brand itself, whose catalogue entry is `wallet` (not
the stored proposal's word for it). Not signed: the card stays open.

Later: bounty create, choosing a bounty winner and deleting a bounty (the wallet pays or refunds
first), gifts and the vanity link have no reusable routine yet; the assistant offers their page.

### Hunts

The brand taps one place per spot; the start is placed a short walk before spot 1
(`autoHuntStart` in `@wadzzo/geo/hunt-geometry`, at most 150 m) and can be dragged in the hunt
maker. The hunt card (`create_hunt`) shows its start flag and spots on the map as faded puzzle
pieces joined by the hunt's line, labelled "Preview · not created yet" until Create (`huntMarkers`,
`shownTrail`); once made, the saved hunt is drawn with every hunt and the chat's preview goes
(`madeHunt`). A confirmed card keeps what it held (`result.card`), so a reload shows that. It has
a **How many fans can play** part (see docs/hunts) and a **Reward for finishing** part: no reward, or one of the
brand's store items and how many fans can claim it (capped at the item's copies; Create waits for
an item once "A store item" is picked). The server saves it with the hunt rules, which refuse an
item that isn't the brand's. A brand-new reward item is made in the hunt maker after creating.
Opening a new or another chat clears the last chat's places from the map (`mapAfter`).

Besides the hunt card, the AI has `find_hunts` and `propose_hunt_change`
(`update_hunt` card: name, clues by spot number, end date). A renamed hunt's paper map is drawn
again in the browser from the saved hunt (`renamedHuntPicture`). A live hunt may only get new
clues and a later end; the hunt rules' words come back otherwise. A hunt made in chat is published
straight away (no review). One still in review from before is published after the change when
nothing is missing. Publish, end, copy and delete are catalogue entries (`maps.hunt.*`).

The AI gets two tools for this, `find_actions` and `run_action`
(`apps/express-wadzzo/src/agent/tools/engine.ts`), only when the job's payload says `engine: true`.
Admins acting for a brand get them too, run as the brand (below).

### Admins acting for a brand

An admin picks a brand at the bottom of the Admin menu (or by a link, `/admin/maps?brand=…`); the map, its cards and the
chat act for that brand.

- **Who:** the brand itself, or an admin whose platform covers the brand's (`canAdminPlatform`;
  root admins: every platform). Never a brand account that is itself an admin, and never the
  admin's own brand: running as an admin account would carry admin powers past every ownership
  check.
- **As the brand:** reads (`/api/agent/act`) and confirmed changes (`agent.confirm` →
  `runAction`) run with the brand's own session (`engineSession`), so they act on the brand only.
- **Audit Log:** every change an admin confirms for a brand from the chat is an `AuditLog` row,
  `action: "assistant.<catalogue id or card type>"`, `entityType: "Creator"`, the admin as actor,
  `meta: { actionId, madeId? }`.
- **Store items: the platform pays.** An admin's `fan.item.create` card (and "Upload new" in a
  hunt's reward step, `maps.hunt.createRewardItem`) is made on the server by
  `createItemPaidByPlatform` (`server/stellar/creator-items.ts`): the brand's own item, issuer
  and copies, with the platform's main account (`MOTHER_SECRET`) as the transaction source,
  paying the issuer account, the storage reserve and the fee. The brand's wallet is never used.
  The `AssetTransaction` row has `method: NONE` (the brand paid nothing); the Audit Log row
  `item.paidByPlatform` has the transaction hash and the XLM the platform paid. A brand making its
  own item signs with its wallet as before (`agent.finishInBrowser` is the brand's only).
- **Hunts:** the Hunt button shows on the admin map; new hunts save for the brand, and the reward
  list is the brand's items (`maps.hunt.rewardItems`). `HuntBrandContext`
  (`apps/brand/src/features/hunts/hunt-brand.ts`) carries the brand to the hunt screens and the
  chat's hunt card.
- **The chat:** the job says `admin: true`; the AI is told it acts for the brand, isn't offered
  `open_page` (portal pages are the admin's own), and hears that the platform pays for new items.

### Several brands at once (admins)

The picker at the bottom of the Admin menu takes several brands, or all (`store/admin-brands.ts`,
kept in the browser). One brand is exactly the section above; with more:

- **Title:** "Assistant for A, B", or "Assistant for Multiple Maps" from three on (tap it for the
  list). Each choice of brands has its own chat, stored under the first brand.
- **Lookups** cover every picked brand and name the brand of each result. The job carries
  `brandIds`, so the worker must be deployed for it; an older worker answers for the first brand.
- **Confirming** makes one copy per brand, for pins, a hotspot, an event or an announcement
  (`executeForBrands`), up to 50 brands. Everything else asks for a single brand first.
- **Not offered:** what belongs to one brand: layers, hunts, tokens, paid tiers, own pin shapes.

### The catalogue (`packages/api/src/brand/assistant/catalogue.ts`)

An allow-list. To add a function:

1. It must act only on the signed-in brand. If it takes ids or a brand id (`takesIds: true`), add
   a row to `CROSS_BRAND` in `assistant/__tests__/cross-brand.db.test.ts`: brand A's call with
   brand B's ids must be refused (for its ownership, not a bad input) or return nothing of B's.
2. Never: admin, sign-in, tokens, AI keys, payment functions, the payout or storage wallet
   (sends, swaps, payouts), deleting the brand, notifications to all fans, fan-side actions. A
   function the wallet signs only with `wallet: true` and a runner in `WALLET_RUNNERS`.
3. Give it a plain `title`, `words` people use, its `area`, and `danger: true` if it deletes,
   spends or ends something (red confirm button). A bare-value input needs `value`.

What's in it: the store (items: make with the wallet, change), the brand page (name and bio,
profile and cover pictures, page token price, membership tiers, posts and own comments,
notifications), bounties (change, approve or reject entries), events and announcements (pin,
delete comments), the map (layers, templates, shapes, map designs, pins, auto-collect, hotspots
and their drops, hunts), QR items, website embeds and the home area.

Left out on purpose: `tag.*` (tags are shared by every brand), `fan.creator.generateRedeemCode`
(no form uses it, and it doesn't check whose item it is).

### Privacy (`assistant/privacy.ts`)

Results pass `hideFanIdentity` and `trimLists` before the AI sees them: emails, usernames, phones
and wallet keys are dropped; a name or address only from a person (an object with an email,
username, user id, picture or wallet beside it, or under a key like `users`, `fans`,
`collectors`); emails and Stellar keys inside text are masked; lists keep 50 items plus
`{ more: n }`.

## Settings

| Name                  | Where                          | What                                                                                                                                                              |
| --------------------- | ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AGENT_ACTION_SECRET` | brand apps **and** task server | The same value, at least 32 characters (`openssl rand -hex 32`). Without it the assistant still chats and drops pins, but can't use the brand's portal functions. |
| `AGENT_ACTION_URL`    | task server (optional)         | Where the brand app is, e.g. `http://localhost:3000`. Default: the platform's `brandUrl`.                                                                         |

## Tests

- `pnpm --filter @wadzzo/api exec vitest run src/brand/assistant` (catalogue, search, privacy,
  answers, starter questions).
- With a local test database (`docs/hunts/README.md`, Tests) and `HUNT_TEST_DATABASE_URL`:
  `cross-brand.db.test.ts`, `agent-act.db.test.ts`, `agent-run-action.db.test.ts`,
  `agent-finish-in-browser.db.test.ts`, `agent-create-hunt.db.test.ts`.
- Task server: `tools/engine.test.ts`, `tools/hunt.test.ts`, `tools/ui.test.ts`, `layer.test.ts`,
  `store.test.ts`.
- Brand app: `placement.test.ts`, `map-pick.test.ts`, `hunt-handoff.test.ts`,
  `cards/action-fields.test.ts`, `cards/hunt-card.test.ts`, `cards/wallet-report.test.ts`.

## Stop, Regenerate, Copy

- **Stop**: while an answer runs, the typing box's send button is ■ Stop (`chat.stop`). The
  portal's `agent.stop` marks the job `CANCELLED` (`cancelJob`, `@wadzzo/jobs`; a plain value of
  the status column) and saves "Stopped." at once; the worker checks before each AI call and tool
  step (`Run.checkStop`) and ends without saving. Finishing or failing a stopped job keeps it
  stopped. Nothing is half-done: while answering, the AI only reads and proposes.
- **Regenerate**: under the newest answer only (`canRegenerate`). `agent.regenerate` takes the
  answer's id (refused when the chat moved on, e.g. another tab), deletes it, cancels its waiting
  changes and queues the same job as sending. One AI use, like sending.
- **Copy**: on every answer with text.
- Copy, Regenerate and the newest answer's cost coin share one row under the answer.
