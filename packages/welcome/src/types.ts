/**
 * ── Onboarding types shared by the web flow and its gate ──────────────────
 */

/** Another account already owns the email that was just confirmed. */
export interface ExistingAccount {
  name: string;
  image?: string | null;
  wallet: string;
}

export type VerifyResult = { kind: "confirmed" } | { kind: "existing"; account: ExistingAccount };

export const isPrivateRelay = (email?: string | null) =>
  !!email && /@privaterelay\.appleid\.com$/i.test(email);

export const errorText = (e: unknown, fallback: string) =>
  e instanceof Error && e.message ? e.message : fallback;
