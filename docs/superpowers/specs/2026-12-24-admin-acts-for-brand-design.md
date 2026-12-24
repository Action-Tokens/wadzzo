# Admins act for a brand, everything included — design

Owner's decisions, 2026-12-24: "Run as the brand (Recommended)"; a store item an admin makes for a
brand is paid for by the platform ("when admin create item form the brand behalf, server will pay
everything"); plus hunts + rewards, a tidier chat for admins, and pin names honoured.

## Why

An admin working for a brand (Admin › All maps, brand picked) should be able to do in the map and
the AI chat everything the brand could do itself. Today they get the map work only: the chat
can't use the brand's other functions (store, posts, events, reports, profile…), the admin map
hides the Hunt button, and reward lists show the admin's own store items.

## Goals

- In the chat, an admin acting for brand B can read and change what B can (the catalogue), each
  change confirmed on a card, as today.
- A new store item for B, made by an admin, belongs to B and is paid for entirely by the platform
  (its main account); B's wallet never signs or pays, so it works for every brand.
- Hunts for B from the admin map (Hunt button) and from the chat, with B's store items as rewards.
- The chat offers an admin only what works, and never links to the admin's own pages as if they
  were B's.
- "A pin called X at <place>" makes a pin named X.

## Non-goals and anti-goals

- No new functions in the catalogue: its rules stay (no payments, payouts, wallet sends, sign-in,
  tokens, AI keys, deleting the brand, notifying all fans).
- Never act for a brand the admin may not manage (another platform, unless a root admin).
- Never sign with, or spend from, a brand's own wallet when an admin acts for it.
- Anti-goal: a change made by an admin that nobody can trace. Every change made for a brand is in
  the Audit Log with the admin's id.

## Approaches

1. **Run as the brand (picked).** The chat runs each function with B's session, as if B were
   signed in. Every function already limits itself to the signed-in brand, so it can only touch B.
   Cost: the functions can't tell an admin did it, so the Audit Log row is written by the chat.
2. Run as the admin, passing "for brand B". Only 7 of the portal's routers accept that; the rest
   would act on the admin's own brand. Rejected: wrong and unsafe.
3. Reading only. Rejected by the owner.

## How it works

- **Who may.** `mayUseEngine` allows the brand itself (not an admin acting for itself, as now)
  and an admin who may manage B's platform (`canAdminPlatform`, root admins: every platform).
- **As the brand.** For an admin, `runCatalogue` (reads, checks and confirmed changes) uses
  `assistantSession(db, B, …)`. The privacy filter on results stays.
- **Audit.** Each confirmed change for B by an admin writes `AuditLog { actorId: admin, action:
  "assistant.<catalogue id>", entityType: "Creator", entityId: B, meta: { conversationId } }`,
  plus the map cards' changes (pins, hotspots, hunts, layers) made from the chat.
- **Wallet (new store item).** For an admin, the item is never made in the browser (that would
  sign with the admin's wallet). The server makes it for B with the platform's main account
  (`MOTHER_SECRET`) as the paying source: it funds B's issuer and the storage reserve and pays the
  fee; B's issuer and storage keys (already kept by the server) sign their parts. The server
  submits it and confirms it, so the card shows the item made. The asset, its issuer and its copies
  are B's, exactly as when B makes one. The transaction row records that the platform paid. The
  brand itself keeps today's flow (its wallet pays and signs).
- **Hunts.** The admin map shows Hunt; the hunt maker saves for B (`creatorId`, already accepted
  by `maps.hunt.save`). Reward lists (maker and chat card) list B's own store items through an
  acting-brand query; the server keeps refusing another brand's item.
- **Tidy chat.** For an admin, the task server is told "acting for B as an admin": no
  `open_page` to portal pages (they would be the admin's), starter questions only of what works,
  and never tool names in the reply text.
- **Pin names.** When the person gives a name, the pins card uses it for that place.

## Left to the builder

Names of helpers, the exact wording of messages (plain, short), and where the acting-brand item
list lives, as long as it uses `resolveActingBrand`.

## Tests that must exist

- Admin of B's platform: a read and a confirmed change act on B, never on the admin's brand; an
  Audit Log row names the admin.
- Admin of another platform: refused. A brand chatting for itself: unchanged. A brand passing
  another brand's id: refused.
- Store item for B by an admin: owned by B (asset, issuer, copies in B's storage), the paying
  source is the platform's main account, B's wallet never signs; the brand making its own item is
  unchanged.
- Reward list for an admin acting for B shows B's items only.
