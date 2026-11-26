/**
 * ── Onboarding types (mobile) ──────────────────────────────────────────────
 * Same as the web's `packages/welcome/src/types.ts`.
 */

/** Another account already owns the email that was just confirmed. */
export interface ExistingAccount {
  name: string;
  image?: string | null;
  /** Stellar public key, shown shortened. */
  wallet: string;
}

export type VerifyResult = { kind: "confirmed" } | { kind: "existing"; account: ExistingAccount };

export const isPrivateRelay = (email?: string | null) =>
  !!email && /@privaterelay\.appleid\.com$/i.test(email);

/** A thrown error's message, or the fallback. */
export const errorText = (e: unknown, fallback: string) =>
  e instanceof Error && e.message ? e.message : fallback;
