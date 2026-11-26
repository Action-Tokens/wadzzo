import { signIn } from "next-auth/react";

import { firebaseAuth } from "../firebase/client";
import { WalletType } from "../wallet-type";

import type {
  AlbedoCredential,
  AppleCredential,
  SignedChallengeCredential,
  SocialProviderCredential,
} from "./auth-credentials";

/** What next-auth's `signIn("credentials")` resolves with. */
export type CredentialSignInResult = Awaited<ReturnType<typeof signIn>>;

const signInWithCredentials = (credentials: Record<string, string | undefined>) =>
  signIn("credentials", { ...credentials, redirect: false });

/**
 * Signs in with an email and password. The server checks them with Firebase itself, so the browser's
 * own Firebase session (left behind by sign-up) is dropped first rather than kept alongside.
 */
export async function signInWithEmailPassword(email: string, password: string) {
  await firebaseAuth.signOut();
  return signInWithCredentials({ email, password, walletType: WalletType.emailPass });
}

export const signInWithAlbedo = ({ pubkey, signature, token, walletType }: AlbedoCredential) =>
  signInWithCredentials({ pubkey, signature, token, walletType });

export const signInWithSignedChallenge = ({
  pubkey,
  signedXDR,
  walletType,
}: SignedChallengeCredential) => signInWithCredentials({ pubkey, signedXDR, walletType });

export const signInWithSocialProvider = ({ email, token, walletType }: SocialProviderCredential) =>
  signInWithCredentials({ email, token, walletType });

export const signInWithApple = ({ email, token, appleToken, walletType }: AppleCredential) =>
  signInWithCredentials({ email, token, appleToken, walletType });

/**
 * Starts a new session from the Apple login still held by Firebase in this
 * browser. Used after the welcome window joins a Hide My Email login to the
 * account of the real email: the server now resolves that login to the
 * joined account. False when there's no Apple login here to reuse.
 */
export async function resignInWithCurrentApple(): Promise<boolean> {
  const user = firebaseAuth.currentUser;
  if (!user?.email) return false;
  const token = await user.getIdToken(true);
  const result = await signInWithApple({ email: user.email, token, walletType: WalletType.apple });
  return Boolean(result?.ok);
}
