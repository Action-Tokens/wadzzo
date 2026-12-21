import { AppError, ErrorCodes } from "@wadzzo/errors";
import { platformBranding } from "@wadzzo/platform/branding";
import { StellarAccount } from "@wadzzo/stellar/account";
import { deleteFirebaseUserByEmail } from "@wadzzo/wallet/server";
import { isCustodialWallet } from "@wadzzo/wallet/shared";

import type { TrpcContext } from "../context";

/** XLM a wallet we hold may still have to spend: small change, not worth stopping someone for. */
const DUST_XLM = 1;

/**
 * Refuses to go on while a wallet we hold the key for (email, Google, Facebook,
 * Apple sign-ups) still has collectibles, tokens or spendable XLM: with the
 * sign-in gone, its owner couldn't reach them again. People with their own wallet
 * app keep their key. When the wallet can't be read, this throws and nothing is
 * deleted.
 */
export async function assertWalletEmpty(user: {
  id: string;
  walletType?: string | null;
}): Promise<void> {
  if (!isCustodialWallet(user.walletType)) return;
  const account = await StellarAccount.load(user.id);
  if (!account) return; // never funded: it holds nothing
  const holdsTokens = account.balances.some(
    (line) => line.asset_type !== "native" && Number(line.balance) > 0,
  );
  if (!holdsTokens && account.spendableXlm() <= DUST_XLM) return;
  throw new AppError(ErrorCodes.PRECONDITION_NOT_MET, {
    message: `Your wallet still holds collectibles or funds, and deleting your account would lock them away for good. Send them to another wallet first, or email ${platformBranding.contact.supportEmail} and we'll help.`,
  });
}

/**
 * Permanently deletes a person's account: every login that opens it, then the
 * `User` row, which cascades to what they made and collected (see the
 * `onDelete`s in schema.prisma). Shared by the fan app and website
 * (`user.deleteAccount`) and Admin › Users (`admin.user.deleteUser`); who may
 * delete whom is the caller's check.
 *
 * Several logins can open one account: its own email, the real email a Hide My
 * Email account confirmed (`contactEmail`), and Hide My Email addresses joined
 * to it (`EmailAlias`).
 *
 * Resolves `false` when there is no such account.
 */
export async function deleteAccount(db: TrpcContext["db"], userId: string): Promise<boolean> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { email: true, contactEmail: true },
  });
  if (!user) return false;

  const aliases = await db.emailAlias.findMany({ where: { userId }, select: { email: true } });
  const emails = new Set(
    [user.email, user.contactEmail, ...aliases.map((a) => a.email)]
      .map((e) => e?.trim().toLowerCase())
      .filter((e): e is string => Boolean(e)),
  );

  // Logins first: if one can't be removed, this throws and the account is still
  // there to try again. No Firebase user for an email (wallet sign-ups) is fine.
  for (const email of emails) {
    // A real email someone else signs in with is theirs, whatever this account says.
    const other = await db.user.findFirst({
      where: {
        id: { not: userId },
        email: { equals: email, mode: "insensitive" },
      },
      select: { id: true },
    });
    const joined = aliases.some((a) => a.email.trim().toLowerCase() === email);
    if (other && !joined) continue;
    await deleteFirebaseUserByEmail(email);
  }

  await db.user.delete({ where: { id: userId } });
  return true;
}
