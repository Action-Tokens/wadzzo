import type { CreateItemStep } from "~/features/stores/use-create-item";

/** Plain parts of the assistant's wallet cards (`wallet-runners.ts`), testable without a wallet. */

/** What the card reports back: done, or the card stays open with the reason. */
export type WalletReport = { ok: boolean; message: string; id?: string };
export type WalletRunner = (input: unknown) => Promise<WalletReport>;

/** The card's button while the wallet works; null when it isn't. */
export function walletStepLabel(step: CreateItemStep): string | null {
  return {
    idle: null,
    creating: "Creating…",
    signing: "Sign in your wallet…",
    confirming: "Confirming…",
  }[step];
}

/** A store item made (its id) or not (null: not signed, or refused; the reason was shown). */
export function itemReport(input: { name: string }, id: number | null): WalletReport {
  const name = `“${input.name.trim()}”`;
  return id === null
    ? { ok: false, message: `${name} wasn't created. You can try again.` }
    : { ok: true, message: `${name} is in your store.`, id: String(id) };
}

/**
 * What the card's button does next. Once the wallet has signed and the item exists, only the
 * chat's record of it is left: pressing again saves that, and never makes the item twice.
 */
export function afterSigning(signed: WalletReport | null): {
  step: "save" | "sign";
  label: string | null;
} {
  return signed?.ok ? { step: "save", label: "Save to the chat" } : { step: "sign", label: null };
}

/** Where a signed result waits until the chat has saved it (it survives a reload). */
export const signedKey = (actionId: string) => `wadzzo:agent-signed:${actionId}`;

/**
 * A wallet change on a chat card: the brand's own wallet signs it here, but for an admin acting
 * for a brand (`creatorId`) the server makes it with the platform paying (docs/assistant), so
 * the card confirms like any other.
 */
export function walletFor(
  wallet: boolean | undefined,
  creatorId: string | undefined,
): { signs: boolean; label: string | null } {
  if (!wallet) return { signs: false, label: null };
  return creatorId
    ? { signs: false, label: "Create (the platform pays)" }
    : { signs: true, label: "Create and sign" };
}

/** A wallet card's title: for an admin acting for a brand, the platform pays (walletFor). */
export function walletTitle(summary: string, creatorId: string | undefined): string {
  return creatorId ? summary.replace(/\(your wallet signs it\)/, "(the platform pays)") : summary;
}
