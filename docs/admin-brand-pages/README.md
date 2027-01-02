# The brand's pages in the Admin view

The Admin view has every page a brand has, under the same name, for the brands chosen at the
bottom of its menu. Map, Pin management and Embed work on all the chosen brands at once
(docs/layers, docs/assistant). The pages here work on **one brand at a time**: with several
chosen, tabs on top of the list say whose page it is.

Events, Templates, Pin shapes, Redeem, Posts, Bounties, Stores, Membership.

## How it works

They are the brand's own pages, not copies.

- `app/(portal)/admin/<page>/page.tsx` re-exports the brand's page; its `layout.tsx` is
  `AdminBrandPages` (`features/admin/brand-pages.tsx`), which gives the page a tRPC client of its
  own that sends the brand in the `x-acting-brand` header (`trpc/provider.tsx`).
- The server (`packages/api/src/brand/acting.ts`) checks the admin's platform covers the brand
  (`mayUseEngine`, as the assistant does) and runs the call with **the brand's** session and
  platform, never the admin's. So each procedure's own ownership checks hold unchanged.
- Only the procedures in `ACTING_PATHS` may be called this way. Each change writes
  `brandPage.<procedure>` to the Audit log with the admin's name.
- Links inside a page go through `useHref()` (`utils/admin-brand.ts`): `/events/new` becomes
  `/admin/events/new`, and pins and hotspots open on the admin map. "Is this mine?" uses
  `useActorId()`, not the session.
- The admin's own brand needs no header. A brand whose account is another admin is refused.

A new call on one of these pages must be added to `ACTING_PATHS`, or it answers "Only the brand
itself can do this". Never add sign-in, AI keys, payments or anything that moves the brand's money.

## Who pays (decided 2027-01-02)

- **Store items: the platform's main wallet**, like the assistant (`createItemPaidByPlatform`,
  `item.paidByPlatform` in the Audit log). Nothing to sign.
- **Bounties: an admin can't create, delete or pick winners**, because that moves the prize. They
  can edit a bounty, review its entries, chat and comment.
- **Gifts: not in Admin.** They come out of the brand's own wallet.
- AI used on these pages counts on the brand's allowance.

Tests: `packages/api/src/brand/__tests__/acting.db.test.ts` (HUNT_TEST_DATABASE_URL),
`utils/admin-brand.test.ts`, `components/shell/nav.test.ts`.
