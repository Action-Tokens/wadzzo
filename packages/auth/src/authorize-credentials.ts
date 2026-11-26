import { verifyMessageSignature } from "@albedo-link/signature-verification";
import axios from "axios";
import { sendEmailVerification, signInWithEmailAndPassword } from "firebase/auth";

import { db } from "@wadzzo/db/server";
import { AppError, ErrorCodes } from "@wadzzo/errors";
import { platformBranding } from "@wadzzo/platform/branding";
import { getCurrentPlatform, getPlatformSlug, recordUserPlatform } from "@wadzzo/platform/server";
import { truncateMiddle } from "@wadzzo/utils/string";
import { PLATFORM_ASSET, USER_ACCOUNT_URL } from "@wadzzo/wallet/config";
import { firebaseAuth } from "@wadzzo/wallet/firebase";
import {
  getOrCreateFirebaseUserFromApple,
  verifyFirebaseIdToken,
  verifyLoginChallenge,
} from "@wadzzo/wallet/server";
import {
  accountServiceResponseSchema,
  authCredentialSchema,
  WalletType,
} from "@wadzzo/wallet/shared";

/** What a successful sign-in resolves to (the shape NextAuth keeps in the JWT). */
export interface AuthenticatedUser {
  id: string;
  name?: string | null;
  email?: string | null;
  image?: string | null;
  walletType: WalletType;
  emailVerified: boolean;
}

/** Wallets that sign a server-issued challenge transaction to prove ownership. */
const SIGNED_CHALLENGE_WALLETS: readonly WalletType[] = [
  WalletType.rabet,
  WalletType.freighter,
  WalletType.walletConnect,
  WalletType.metamask,
  WalletType.xBull,
  WalletType.hana,
  WalletType.hotWallet,
];

/**
 * The one implementation of "turn a credential into a user", shared by every
 * web app (NextAuth's CredentialsProvider) and the mobile API
 * (`POST /api/mobile/v1/auth/session`), so they can never disagree about who
 * someone is.
 *
 * `input` is whatever the client sent, so it is validated here, once, for every caller.
 *
 * Throws `WALLET_AUTH_FAILED` for a bad credential (Firebase error strings like
 * "Firebase: Error (auth/unverified-email)." are meant to reach the client).
 */
export async function authorizeCredentials(input: unknown): Promise<AuthenticatedUser | null> {
  const parsed = authCredentialSchema.safeParse(input);
  if (!parsed.success) {
    throw new AppError(ErrorCodes.WALLET_AUTH_FAILED, {
      message: "That sign-in request is incomplete or malformed.",
    });
  }
  const credential = parsed.data;

  switch (credential.walletType) {
    case WalletType.emailPass: {
      const { email, password, fromAppSign } = credential;
      const { user } = await signInWithEmailAndPassword(firebaseAuth, email, password);

      // Platforms that don't require it (Clinton County, for now) let an unverified email account in.
      const verified = user.emailVerified || !platformBranding.auth.requireEmailVerification;
      if (!verified) {
        await sendEmailVerification(user);
        throw new AppError(ErrorCodes.WALLET_AUTH_FAILED, {
          message: "Firebase: Error (auth/unverified-email).",
        });
      }
      const { publicKey } = await requestAccountPublicKey({ email, uid: user.uid, fromAppSign });
      const dbUser = await findOrCreateUser({
        publicKey,
        fromAppSign,
        email,
        signUpMethod: WalletType.emailPass,
      });
      return {
        ...dbUser,
        walletType: WalletType.emailPass,
        email,
        emailVerified: verified,
      };
    }

    case WalletType.albedo: {
      const { pubkey, signature, token, fromAppSign } = credential;
      if (!verifyMessageSignature(pubkey, token, signature)) throw invalidSignature();
      const dbUser = await findOrCreateUser({
        publicKey: pubkey,
        fromAppSign,
        signUpMethod: credential.walletType,
      });
      return { ...dbUser, walletType: WalletType.albedo, emailVerified: true };
    }

    case WalletType.google:
    case WalletType.facebook: {
      const { token, email, fromAppSign } = credential;
      const { uid } = await verifyFirebaseIdToken(token);
      const { publicKey } = await requestAccountPublicKey({ uid, email, fromAppSign });
      const dbUser = await findOrCreateUser({
        publicKey,
        fromAppSign,
        email,
        signUpMethod: credential.walletType,
      });
      return { ...dbUser, walletType: credential.walletType, email, emailVerified: true };
    }

    case WalletType.apple: {
      const { appleToken, token, email, fromAppSign } = credential;
      let uid: string;
      let accountEmail = email;
      if (token) {
        ({ uid } = await verifyFirebaseIdToken(token));
      } else if (appleToken) {
        // The account comes from the Apple token itself, not from the email the client sent.
        const firebaseUser = await getOrCreateFirebaseUserFromApple(appleToken);
        uid = firebaseUser.uid;
        accountEmail = firebaseUser.email ?? email;
      } else {
        return null;
      }
      // A Hide My Email address joined to the account of the real email
      // (the welcome window's "continue as that account") signs in there.
      const joined = await aliasedUser(accountEmail);
      if (joined) {
        await recordUserPlatform(await getCurrentPlatform(), joined.id, {
          signUpMethod: credential.walletType,
          isNewUser: false,
        });
        return { ...joined, walletType: credential.walletType, emailVerified: true };
      }
      const { publicKey } = await requestAccountPublicKey({
        uid,
        email: accountEmail,
        fromAppSign,
      });
      const dbUser = await findOrCreateUser({
        publicKey,
        fromAppSign,
        email: accountEmail,
        signUpMethod: credential.walletType,
      });
      return {
        ...dbUser,
        walletType: credential.walletType,
        email: accountEmail,
        emailVerified: true,
      };
    }

    default: {
      if (SIGNED_CHALLENGE_WALLETS.includes(credential.walletType)) {
        const { pubkey, signedXDR, fromAppSign } = credential;
        if (!verifyLoginChallenge({ publicKey: pubkey, xdr: signedXDR })) {
          throw invalidSignature();
        }
        const dbUser = await findOrCreateUser({
          publicKey: pubkey,
          fromAppSign,
          signUpMethod: credential.walletType,
        });
        return { ...dbUser, walletType: credential.walletType, emailVerified: true };
      }
      return null;
    }
  }
}

/**
 * The account an Apple Hide My Email address was joined to, if any. Its own
 * `email` is what the session carries: custodial signing is keyed by it.
 */
async function aliasedUser(email: string) {
  const alias = await db.emailAlias.findUnique({
    where: { email: email.trim().toLowerCase() },
    select: { user: { select: { id: true, name: true, email: true, image: true } } },
  });
  if (!alias?.user.email) return null;
  return alias.user;
}

const invalidSignature = () =>
  new AppError(ErrorCodes.WALLET_AUTH_FAILED, { message: "Invalid signature" });

/** The user row for a public key: created on first sign-in, topped up with email / sign-up method after. */
/**
 * A new account's name: the part of its email before the @ ("sam.lee" for
 * sam.lee@gmail.com), or the wallet's first 4…last 4 ("GABC...WXYZ") when
 * there's no email or it's a hidden Apple one (random letters). Names can
 * repeat; people change theirs in the onboarding or their profile.
 */
export function defaultName(publicKey: string, email?: string | null): string {
  const local = email && !/@privaterelay\.appleid\.com$/i.test(email) ? email.split("@")[0] : "";
  const fromEmail = (local ?? "").trim().slice(0, 40);
  return fromEmail || truncateMiddle(publicKey, 4, 4);
}

async function findOrCreateUser(input: {
  publicKey: string;
  fromAppSign?: string;
  email?: string;
  signUpMethod?: string;
}) {
  const { publicKey, fromAppSign, email, signUpMethod } = input;
  const platform = await getCurrentPlatform();
  const existing = await db.user.findUnique({ where: { id: publicKey } });

  if (existing) {
    await recordUserPlatform(platform, existing.id, { signUpMethod, isNewUser: false });
    if (!existing.email && email) {
      await db.user.update({ where: { id: publicKey }, data: { email } });
    }
    if (!existing.firstSignUpMethod && signUpMethod) {
      await db.user.update({ where: { id: publicKey }, data: { firstSignUpMethod: signUpMethod } });
    }
    return existing;
  }

  const created = await db.user.create({
    data: {
      id: publicKey,
      name: defaultName(publicKey, email),
      fromAppSignup: fromAppSign === "true",
      email,
      firstSignUpMethod: signUpMethod,
      signupPlatformId: platform.id,
    },
  });
  await recordUserPlatform(platform, created.id, { signUpMethod, isNewUser: true });
  return created;
}

/** Asks the accounts service for (and, first time, creates) the Stellar account of a Firebase user. */
async function requestAccountPublicKey(input: {
  uid: string;
  email: string;
  fromAppSign: string | undefined;
}) {
  const response = await axios.get<unknown>(USER_ACCOUNT_URL, {
    params: {
      uid: input.uid,
      email: input.email,
      from: PLATFORM_ASSET.code,
      // registered platforms are funded by their own account (stellar-accounts config/platforms)
      platform: getPlatformSlug(),
      fromAppSign: input.fromAppSign ? "true" : "false",
    },
  });
  return accountServiceResponseSchema.parse(response.data);
}
