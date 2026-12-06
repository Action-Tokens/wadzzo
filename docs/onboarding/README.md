# Onboarding, one account per person, SMTP email, app updates

Handoff notes so work can continue from any session. Last updated 2026-11-27.
Merged to `main` as `ddede211` (branch `feature/onboarding`), plus the email
fix `b6fcca72`.

## The rules (decided by the product owner, don't change without asking)

- **No usernames.** Display names are free text and may repeat; the user id
  (Stellar public key) is the unique key. The `User.username` column still
  exists in the schema but nothing uses it.
- **New account names**: the email before the `@` (`sam.lee@gmail.com` →
  `sam.lee`); the wallet's first 4…last 4 (`GABC...WXYZ`) when there's no
  email or it's a Hide My Email address. `defaultName()` in
  `packages/auth/src/authorize-credentials.ts`.
- **Web** (AR app, marketplace, brand portal): only Apple **Hide My Email**
  (`@privaterelay.appleid.com`) accounts see onboarding, and only the email
  step: real email → 6-digit code. Blocking (Sign out is the only way out).
  Wallet, Google/Facebook, email + password, Apple public email: nothing.
- **Mobile app**: every account sees the photo + name step **once**.
  Skip counts as done; finishing or skipping sets `User.onboardedAt` and it
  never shows again (finishing on the web counts too). Hide My Email
  accounts also get the email step first and can't skip until it's confirmed.
- **Terms**: the "By continuing you agree…" line is on the first screen;
  Continue or Skip records `termsAcceptedAt` + `termsVersion`
  (`TERMS_VERSION` in `packages/api/src/shared/onboarding.ts`).
- **Email already has an account** → "You already have an account →
  Continue as …": the hidden Apple address is linked (`EmailAlias`) to that
  account and Sign in with Apple opens it from then on.
- **A Hide My Email account that has items can't be joined** (pins, assets,
  coins > 0, rewards, purchases, bounty wins, a brand: `hasOwnItems()`),
  so nothing gets stranded. Checked on verify and again on continue. On-chain
  wallet balances are not checked (DB only).
- **One person, one account**: after a Hide My Email account confirms
  `sam@gmail.com` (`User.contactEmail`), signing in with Google, Facebook,
  email + password or Apple-with-public-email using that email opens the
  same account, if no account already signs in with that email.
  Only a provider-verified email counts (`confirmedOnHiddenAccount()`).
- **Finish screen**: strong "completeness" animation (ring, check, ripples,
  confetti, checklist, button).

## Where the code is

| Part | Files |
|---|---|
| Server logic (tRPC, shared by ar/market/brand) | `packages/api/src/shared/onboarding.ts` |
| Mobile REST routes (call the tRPC router) | `packages/api/src/ar/mobile/routes.ts`: `GET /me/onboarding`, `POST /me/onboarding/profile`, `/email/code`, `/email/verify`, `/email/continue`, `/finish`; `GET /app/version` |
| Sign-in (web + mobile share it) | `packages/auth/src/authorize-credentials.ts` (`aliasedUser`, `confirmedOnHiddenAccount`, `signInTo`, `defaultName`) |
| Web UI package | `packages/welcome` (`@wadzzo/welcome`): `Onboarding.tsx`, `WelcomeGate.tsx`, `ambient.tsx`, `parts.tsx`, `types.ts`, `welcome.css` |
| Web gates per app | `apps/ar/src/components/welcome/WelcomeGate.tsx`, `apps/market/src/components/welcome/welcome-gate.tsx`, `apps/brand/src/components/welcome/welcome-gate.tsx` (market/brand mounted in `providers.tsx`) |
| Mobile UI | `apps/mobile/src/components/welcome/` (`Onboarding.tsx`, `WelcomeGate.tsx`, `ambient.tsx`, `brandMotion.tsx`, `Celebrate.tsx`, `CodeInput.tsx`, `types.ts`, `brand.ts`) |
| Email (SMTP) | `packages/api/src/shared/email/mailer.ts` (`sendEmail`, `sendRequiredEmail`, `bareAddress`) |
| App versions / update prompts | server `packages/api/src/ar/mobile/version.ts`; admin router `packages/api/src/brand/routers/admin/appReleases.ts`; admin page `apps/brand/src/features/admin/app-releases-page.tsx` (`/admin/app-releases`); mobile `apps/mobile/src/components/update/` + `src/lib/appUpdate.ts` |
| Schema | `User.contactEmail` (unique), `onboardedAt`, `termsAcceptedAt`, `termsVersion`; models `EmailCode`, `EmailAlias`, `AppRelease`; `User.name` no longer unique |

Server facts: codes are 6 digits, stored hashed (`sha256(userId:email:code)`),
valid 10 minutes, 5 tries. `onboarding.state({ surface: "app" | "web" })`
returns `needed` + `account.{needsRealEmail, profileStep}`.

## Gotchas learned the hard way

- **Mobile colour classes** are `text-ar-dim` / `text-ar-faint` (see
  `apps/mobile/tailwind.config.js`). `text-ar-text-dim` doesn't exist and
  silently renders black.
- **NativeWind drops a Pressable `style` function** when `className` is set;
  use a plain style object.
- Mobile text inputs need `keyboardAppearance={theme}` (app theme can differ
  from the phone's).
- Mobile onboarding dim layer over the animated background: 25% dark / 20%
  light (the user wants the background clearly visible); the name field is
  92% opaque so background words don't cross it.
- iOS photo crop (`pickFromLibrary({ square: true })`) opens slowly; a
  spinner shows while it opens.
- **Prisma P2002** with the pg adapter: detect by duck typing, not
  `instanceof`.
- Web theme: the shared `wadzzo-theme` cookie wins over each site's
  localStorage (AR's boot script in `apps/ar/src/app/layout.tsx`).
- The Clinton theme has no marketplace file; the marketplace shows Wadzzo
  green with Clinton copy.
- Next dev servers exit once after printing an upgrade notice; just start
  them again.

## Testing (how it was done)

- Unit: `packages/api` (145 tests), `packages/auth` (24 tests, including
  one-account and security cases).
- End to end against the dev DB + a running AR dev server: throwaway users
  with ids starting `GZZONB` / `GZZMTX` / `GZZWEB`, mobile bearer tokens
  signed with `MOBILE_JWT_SECRET || NEXTAUTH_SECRET`, web sessions via
  `next-auth/jwt` `encode`, and a known code planted by writing the hash into
  `EmailCode`. Always delete the test users afterwards.
- Browser tests use `127.0.0.1:<port>` so the owner's `localhost` session
  isn't touched. Only `apps/brand/next.config.js` allows `127.0.0.1` in dev;
  add `allowedDevOrigins: ["127.0.0.1"]` temporarily to ar/market if needed,
  then revert. Sign-out from `127.0.0.1` doesn't clear the session there
  (`NEXTAUTH_URL` is localhost); clear it with `/api/auth/signout`.
- Ports: brand 3000, marketplace 3001, AR 3005 (`--webpack`), Metro 8081.
  `PLATFORM_SLUG=clintoncounty` for Clinton.
- iPhone: `xcrun devicectl device process launch --device <id>
  --terminate-existing --payload-url "com.thebillboardapp.wadzzo://…"
  com.thebillboardapp.wadzzo`. The dev preview screens were deleted before
  merging; recreate locally if needed and don't commit them.

## Production state (2026-11-27)

- **Database**: in sync with the schema, applied by hand (never
  `prisma db push`): dropped `User_name_key`, created `AppRelease`. 176
  users before and after. One remaining diff left on purpose:
  `ALTER TABLE "jobs" ALTER COLUMN "updatedAt" DROP DEFAULT` (another
  service may rely on that default; ask before changing).
- **Vercel** (team `wadzzo2023s-projects`; projects `app-wadzzo`,
  `marketplace-wadzzo`, `brand-wadzzo`, `clinton-ar`, `brand-clinton`):
  `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` set for
  Production + Preview (Gmail SMTP as `support@wadzzo.com`, port 465). The
  sender name is the platform's (`"Clinton, IA" <support@wadzzo.com>`).
- Preview builds of `app-wadzzo` and `clinton-ar` fail: their Preview
  environment lacks basic vars (`NEXT_PUBLIC_URL`, `RUBY_ACCOUNTS_SECRET`…).
  Not caused by this work.

## Open items

1. **App Store risk (decide before submitting iOS)**: Apple rejects apps that
   require an email after Sign in with Apple (Guideline 4.0 / 5.1.1). Our app
   blocks Hide My Email users until they confirm a real email. Recommended:
   make the email step optional in the iPhone app only, keep the web
   blocking. Waiting on the owner's decision.
2. Remove the old `NEXT_PUBLIC_NODEMAILER_USER` / `_PASS` from
   `marketplace-wadzzo`, `brand-wadzzo`, `brand-clinton` (unused; a
   `NEXT_PUBLIC_` secret shouldn't exist). Needs the owner's OK (deleting
   loses the value).
3. Check the production deploys of `main` went live and the email sends.
4. Real-device test with real sign-ins: new Hide My Email account, Google,
   skip + reopen, photo, "Continue as" an existing account, then Google
   with a confirmed email opening the same account.
5. Google sign-in passes the client-sent email (not the token's) to the
   accounts service when asking for the wallet. Find out whether that
   service keys wallets by email or by Firebase uid; if by email, use the
   verified token email there too.
6. After the iOS build is approved, publish the version on the brand portal's
   **App releases** page so older apps get the update prompt.
7. The terms page (`LEGAL.terms` link) still needs to be published.
8. The owner pasted the production DB password in chat on 2026-11-27;
   suggested rotating it.

## Working rules for this repo (from the owner)

- Never commit a `Co-Authored-By: Claude` trailer or any Claude attribution.
- Never change an existing `/api/mobile/v1` contract; add routes instead.
- Platform copy comes from `@wadzzo/platform/branding`.
- Commit only when asked; never commit `docs/map-editor/`.
- Mobile uses npm / `npx expo install`, never pnpm.
- Never `prisma db push`; diff with `prisma migrate diff` and apply reviewed
  SQL that removes no data.
- Ask before deleting production data.
