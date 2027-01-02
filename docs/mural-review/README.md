# Mural review

Fans find murals with the AR camera (apps/ar/docs/murals/plan.md). A mural belongs to the
**platform** it was scanned on, not to a brand. Admins review them in Admin › Mural review, brands
in Creator › Mural review. It is the same page (`features/admin/murals-page.tsx`, `admin` prop).

Decided by the user 2027-01-02: every **approved brand** gets it, and sees **its own platform's**
murals, also when it works on Wadzzo's portal. All brands of a platform share the same list, so
one brand's decision counts for everyone.

|                                                            | Brand | Admin       |
| ---------------------------------------------------------- | ----- | ----------- |
| Approve, reject as "not a mural", move back to review      | yes   | yes         |
| Title, artist, cover photo                                 | yes   | yes         |
| Reject as fraud, or undo it (moves fans' coins)            | no    | yes         |
| Merge duplicates, settings                                 | no    | yes         |
| Who scanned it, where they stood, coins paid, Vision notes | no    | yes         |
| Insights                                                   | no    | Wadzzo only |

- Rules: `packages/api/src/brand/server/mural-review.ts`, used by `routers/admin/murals.ts`
  (admins) and `routers/murals.ts` (brands).
- Every decision, and a brand's edits, are in the Audit log with who made them (`byBrand`).
- Tests: `packages/api/src/brand/__tests__/murals.db.test.ts` (HUNT_TEST_DATABASE_URL).
