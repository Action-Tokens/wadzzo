# Brand assistant, part 1: the base — design

Status: approved in conversation on 2026-12-23 (choices below); this document awaits the owner's read.
Owner's words: "brand can [see] all the information about their brand … and can do anything by chatting …
only about their brand, not other brand … more simple UX", "so that a 10 years child also can drop
pins, drop hotspot, drop hunts".

## Why

Brands should be able to run their whole portal by talking to one assistant: ask anything about their
own brand (pins, store, redeems, AI credits, reports…) and make any change, with an experience simple
enough that a 10-year-old could drop a pin, a hotspot or a hunt. The users are **brand owners** (adults);
"a 10-year-old could do it" is the bar for simplicity, not the audience. There are no child accounts,
so no extra approval or moderation layer is needed.

Today the assistant is "Ask the map": a panel on Pins › Map only (`apps/brand/src/features/agent/`),
run on the task server (`apps/express-wadzzo/src/agent/`), with hand-written tools for places, pins,
hotspots, events, announcements and collection reports. It knows nothing about hunts, the store, posts,
redeems, credits, reports or settings, and nothing about the layer the brand is in. AI apps reach the
same assistant over MCP (`docs/MCP.md`), so whatever it learns works there too.

## The whole plan (five parts, one after another)

1. **Base** (this document): the assistant on every page, the layer chip, three big start buttons,
   answering by tapping the map, and an engine that lets it use any of the brand's own portal functions.
2. **Map:** hunts (the hunt maker opened filled in), pin/hotspot polish, map design.
3. **Store:** stores, items, redeem codes, gifts.
4. **Posts and events:** posts, bounties, events, announcements, notifications.
5. **Insights and account:** reports, AI & credits, wallet balance, membership, settings, templates,
   pin shapes.

Part 1 builds the engine and a first catalogue (mostly reading, a few safe changes); each later part
widens the catalogue for its area and adds polish (better cards, wording, filled-in editors). Each
later part gets its own design.

## Goals (part 1)

- One **Ask** button on every brand portal page opens the same assistant, with the same chats.
- On Pins › Map it keeps drawing its results on the map, as today.
- A **"Working in"** chip shows the layer new things go in, and the assistant knows that layer.
- Three big start buttons: **📍 Drop pins**, **⭕ Make a hotspot**, **🧩 Make a hunt**; typing still works.
- The assistant asks one thing at a time with tap buttons, and can ask "tap where you want it" on the map.
- It can read anything of the brand's own and propose any change, through the engine below.

## Non-goals (part 1)

- Making hunts end to end (part 2; in part 1 "Make a hunt" may only gather spots and open the maker).
- Voice input (idea kept for later).
- Child accounts, adult approval, moderation.
- Admin work: the assistant never offers admin or super-admin functions, even to an admin. Admins
  acting for a brand keep doing that from Admin › All maps.

## Anti-goals (a failure even if it works)

- The assistant reads or changes **another brand's** data, or shows the AI collectors' names/emails
  or any secret.
- A change happens **without the brand confirming it** on a card.
- The AI **signs a wallet transaction** for the brand.
- The AI gets worse because it is handed hundreds of tools at once.
- The panel is harder to use than today (more words, more steps).

## Constraints

- Brand data only. Every call runs as the signed-in person with the same checks as the pages
  (`creatorProcedure` / `protectedProcedure` in `packages/api/src/brand/trpc.ts`).
- Wallet-signed actions (Stellar items, gifts, payments) are signed by the brand in the browser.
- The agent contract lives only in `@wadzzo/agent-contract`; both sides import it.
- The MCP tools (`docs/MCP.md`) must keep working; new proposal kinds must be confirmable there too
  (`confirm_proposal`), or be marked "open in the portal to finish".
- Plain, short copy; the brand's language; no markdown tables in replies (as today).
- Chats from before this change still show (old proposals stay readable, as `create_trail` does).

## Approaches considered

- **A. Hand-written tools per area** (read tools + confirm cards), and **B. open the right page filled
  in** for wallet actions and big editors. Safest and clearest, slower to cover everything. Recommended.
- **C. Let the AI call every portal function directly.** Covers everything at once; risks are safety
  and answer quality with ~410 functions.
- **Owner's pick: C**, built with the guard rails below. B is still used where C can't finish a job
  (wallet signing, the hunt maker, the map editor) in later parts.

## Decisions (made with the owner)

| Question | Decision |
| --- | --- |
| Who uses it | Brand owners |
| Layer rules | Chip + the AI knows the layer, lists stay in it, its name guides searches, every card says where things go (Regular included) |
| Starting | Three big buttons + chat |
| A hunt from the chat (part 2) | Fill the hunt maker; the brand presses Create map / Save draft there |
| Guiding | The AI leads, one question at a time, with a new "tap the map" answer |
| Reach | Call everything directly (C), with guard rails |
| Order | Base, Map, Store, Posts, Insights |
| Where | On every page |

## Design

### What the brand sees

- **Ask button.** On every portal page (bottom right, where "Ask the map" sits today). It opens the
  assistant as a side panel. On Pins › Map it is the same panel as today, and results still show on
  the map. On other pages, a place or pin result offers "Show on the map", which opens Pins › Map.
- **Header.** Title "Assistant", the chat history and new-chat buttons (as today), and under the title
  the **Working in** chip: layer icon, colour and name, or "Regular drops". Tapping it opens the Layers
  panel on the map page; on other pages it opens a small layer picker. The chip uses the same
  selected-layer store as the map (`features/pins/layers/selected-layer`).
- **Empty chat.** A greeting, then three big buttons in one column (at least 56 px tall, an emoji, a
  short label, one line under it):
  - 📍 **Drop pins** — "Put collectibles on the map"
  - ⭕ **Make a hotspot** — "An area that drops pins again and again"
  - 🧩 **Make a hunt** — "Spots fans find to finish a puzzle"
  Under them, 2–3 example questions (today's suggestions), now page-aware: on the store page, store
  examples; on reports, report examples.
- **A button starts a guided chat.** The AI asks one question at a time with tap answers (the existing
  choices card). Where a place is needed, it asks with a **Tap the map** card: "Tap where you want it"
  with a big button; pressing it shows the map (on other pages, it opens Pins › Map with the chat
  still open), the brand taps, a marker drops, and the card fills in "Picked: near Main St" with
  **Use this** / **Pick again**. Several taps are allowed when the AI asks for several spots (hunts).
- **Every change is a card.** Plain summary ("Change the price of Gold Coin from 5 to 8"), what it
  touches, where new things go ("These pins go in layer Hospitals" / "…as regular drops"), and one big
  confirm button. Deleting, spending or ending things get a red confirm button and say so.
- **Wallet actions** (later parts) show **Open in portal to sign** on their card: the right page opens
  with the form filled in, and the brand signs there. Part 1 leaves them out (see Calls below).
- **Layer switch mid-chat.** When the chip changes, the next reply starts from the new layer and the
  panel shows a quiet line: "Now working in Schools".

### What the assistant knows

- The brand facts it gets today, plus: the page the brand is on, and the layer they're in (name, icon,
  what's in it: counts of pins, hotspots, hunts). Lists and questions ("my pins", "what expires") stay
  in that layer unless the brand says "all layers". In a named layer it uses the name to guide searches
  ("Hospitals" + "drop pins near me" → hospitals); in Regular it asks what kind of places.
- The page and layer travel with each message (`AgentRunPayload` gains `page` and `layerId`).

### The engine: finding and running the brand's portal functions

Two new agent tools instead of hundreds:

- **`find_actions(what)`**: returns up to ~8 matching portal functions for words like "store items",
  "redeem codes", "ai credits": each with its id (the tRPC path, e.g. `fan.asset.myAssets`), whether
  it reads or changes, a one-line plain description, and the shape of its input (from its zod schema,
  turned into JSON Schema, trimmed).
- **`run_action(id, input)`**:
  - A **read** runs at once, as the person, and its result is handed to the AI after the same privacy
    filter as today (no collector names or emails, no secrets, no wallet keys; long lists trimmed with
    a count).
  - A **change** never runs from the AI. It becomes a new proposal kind, `{ type: "run_action", id,
    input, summary }`, shown as a card. Confirming runs it in the brand app as the person
    (`agent.confirm`), and the MCP `confirm_proposal` does the same.
  - A change that returns a transaction to sign is marked **sign in portal** and its card opens the
    page to sign instead.

The list of allowed functions is a **catalogue** kept in code next to the routers (an allow-list, not
everything found): for each function, its id, read or change, "danger" (delete / spend / end), "needs
wallet", the page that does the same thing (for "Open in portal"), and the one-line description. Only
brand functions are listed: nothing from admin or super-admin, sign-in, tokens, wallet secrets, or
lists that show other brands. A function that takes a brand id or another record's id is listed only
if its own checks refuse records of other brands; a test proves this for each listed function (calling
it as brand A with brand B's ids must fail or return nothing). Functions not in the catalogue can't be
found or run. The catalogue starts with the brand's own areas (pins, hotspots, hunts, layers, events,
announcements, store and items, redeem, gifts, posts, bounties, reports, AI usage and credits, wallet
balance, membership, templates, pin shapes, embeds, settings), and grows part by part.

The existing hand-written tools stay (they give better cards for pins, hotspots, events and places);
the engine covers the rest.

### Safety, in one list

- Runs as the person; same checks as the pages; catalogue allow-list; per-function cross-brand test.
- Changes only by confirm card (in the panel or MCP `confirm_proposal`); red confirm for danger.
- Wallet transactions only signed by the brand in the portal.
- Privacy filter on every result before the AI sees it.
- Admins get the brand-level catalogue only.
- Each run_action is logged with the person, function and result code (not the full input).

## Calls made after the builder check (owner said "continue to build")

1. **Admins.** The engine (`find_actions` / `run_action`) is only offered when the person chatting is
   the brand itself and is not an admin or super-admin. Reason: most portal functions act on the
   signed-in person, and admins pass ownership checks on every brand's records, so an admin run could
   touch other brands. Admins keep today's hand-written tools (and the admin view keeps working).
2. **Catalogue size in part 1.** Every area gets its reading functions that act only on the
   signed-in brand (no record ids in their input). A function that takes record ids is listed only if
   the cross-brand test for it passes; one that fails is left out (no router fixes in part 1). Changes
   in part 1: a short list of simple, non-wallet edits (store item name/price/description, post
   edits, event and announcement fields already covered, layer rename), each with its cross-brand test.
3. **Wallet functions** are left out of part 1's catalogue (no "Open in portal to sign" yet). Asked
   to do one, the assistant says which page does it and links there.
4. **Privacy.** The AI never sees fan identity: names, emails, usernames, wallet addresses (Stellar
   `G…` keys), phone numbers. Fields with those names are removed and values that look like an email
   or a Stellar address are masked, before the AI sees a result. The brand sees the same filtered
   result; to see who, the card links to the portal page that shows it.
5. **Never listed**, even with a red button: the payout or storage wallet, deleting the brand, AI
   provider keys, MCP tokens, membership payments, and notifications sent to all fans. Reason: engine
   reads pass fan-written text to the AI, which might try to steer it.

## Left to the builder

- **Where reads run.** The agent runs on the task server, which doesn't load `@wadzzo/api` today. Either
  build a tRPC caller there (`createCallerFactory` + `createInnerTrpcContext`, as the MCP server does in
  `packages/api/src/brand/mcp/server.ts`), or have the task server call the brand app through a signed
  internal route. Pick the one that runs cleanly outside Next; say which in the plan.
- How the catalogue's input shapes are produced (zod → JSON Schema at build time or at start-up) and
  trimmed.
- The exact search behind `find_actions` (keyword and synonym match on descriptions is enough to start).
- Mounting the panel on every page (likely the portal layout) without double-mounting on the map page.
- The small layer picker on non-map pages.
- Exact copy, within the rules above.

## Done when

- The Ask button and panel work on every brand page, with one chat history.
- The chip shows and switches the layer; new pins and hotspots from the chat go in it; the assistant's
  answers stay in it.
- The three buttons start guided chats; "tap the map" works on the map page and from other pages.
- Asked "how many AI credits do I have left?", "list my store items", "how many redeem codes were
  used?", it answers from the brand's data via the engine.
- Asked to change something outside today's tools (for example an item's price), it shows a card, and
  confirming makes the change.
- The cross-brand test passes for every catalogue function, and the MCP tools still work.
