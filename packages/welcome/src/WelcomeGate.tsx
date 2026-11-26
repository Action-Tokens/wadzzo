"use client";

import { useEffect, useMemo, useState } from "react";

import { AppError, ErrorCodes } from "@wadzzo/errors";

import { Onboarding, type OnboardingAccount, type OnboardingController } from "./Onboarding";
import type { VerifyResult } from "./types";

/** What `onboarding.state` answers (the shared tRPC router). */
export interface OnboardingState {
  needed: boolean;
  account: OnboardingAccount;
}

/**
 * The app's plain tRPC client for the shared `onboarding` router
 * (`api.useUtils().client.onboarding`), typed by shape so every app's
 * router fits.
 */
export interface OnboardingClient {
  state: { query: (input?: { surface?: "app" | "web" }) => Promise<OnboardingState> };
  imageUploadUrl: {
    mutate: (input: {
      fileName: string;
      fileType: string;
      fileSize: number;
      checksum: string;
    }) => Promise<{ uploadUrl: string; fileUrl: string }>;
  };
  saveProfile: {
    mutate: (input: { name?: string | null; image?: string | null }) => Promise<unknown>;
  };
  sendEmailCode: { mutate: (input: { email: string }) => Promise<unknown> };
  verifyEmailCode: { mutate: (input: { email: string; code: string }) => Promise<VerifyResult> };
  continueAsExisting: { mutate: () => Promise<{ id: string }> };
  finish: { mutate: (input: { surface?: "app" | "web"; skipped?: boolean }) => Promise<unknown> };
}

async function sha256Hex(file: File) {
  const hash = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * ── Onboarding gate (web) ──────────────────────────────────────────────────
 *
 * After sign-in, asks the server whether this account has to confirm a real
 * email (Apple "Hide My Email" only; nobody else sees anything on the web)
 * and covers the page until it has. Once shown it stays up until the finish,
 * even when "continue as that account" swaps the signed-in user mid-way.
 *
 * Used by the AR web app, the marketplace and the brand portal; each passes
 * its own client, sign-out and Apple re-sign-in.
 */
export function WelcomeGate({
  userId,
  client,
  signOut,
  resignInWithApple,
  onFinished,
}: {
  /** The signed-in user, or null. */
  userId: string | null;
  client: OnboardingClient;
  signOut: () => void;
  /** Starts a session again from the Apple login in this browser (after joining). */
  resignInWithApple: () => Promise<boolean>;
  /** After the finish: refresh whatever the app shows about the user. */
  onFinished?: () => void;
}) {
  // The users this window belongs to: whoever it was opened for, plus the
  // account joined mid-way.
  const [shown, setShown] = useState<{ owners: string[]; account: OnboardingAccount } | null>(
    null,
  );
  const [closedFor, setClosedFor] = useState<string | null>(null);
  const ownedHere = !!userId && !!shown?.owners.includes(userId);

  useEffect(() => {
    if (!userId || ownedHere || closedFor === userId) return;
    let live = true;
    client.state
      .query({ surface: "web" })
      .then((s) => {
        if (live && s.needed) setShown({ owners: [userId], account: s.account });
      })
      .catch(() => undefined); // offline: ask again on the next sign-in or visit
    return () => {
      live = false;
    };
  }, [userId, ownedHere, closedFor, client]);

  const controller = useMemo<OnboardingController>(() => {
    const upload = async (file: File) => {
      const signed = await client.imageUploadUrl.mutate({
        fileName: file.name,
        fileType: file.type,
        fileSize: file.size,
        checksum: await sha256Hex(file),
      });
      const res = await fetch(signed.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
      });
      if (!res.ok) {
        throw new AppError(ErrorCodes.UPLOAD_FAILED, {
          message: "Couldn’t upload the photo. Try again.",
        });
      }
      return signed.fileUrl;
    };
    return {
      async sendCode(email) {
        await client.sendEmailCode.mutate({ email });
      },
      verifyCode: (email, code) => client.verifyEmailCode.mutate({ email, code }),
      async continueAsExisting() {
        const joined = await client.continueAsExisting.mutate();
        setShown((s) => s && { ...s, owners: [...s.owners, joined.id] });
        // The Apple login in this browser now resolves to the joined account.
        // If it can't be reused (expired, or another browser), sign out: the
        // join is saved, so the next Sign in with Apple opens that account.
        if (!(await resignInWithApple())) {
          setShown(null);
          signOut();
          throw new AppError(ErrorCodes.AUTH_SESSION_EXPIRED, {
            message: "Joined. Sign in with Apple again to continue.",
          });
        }
      },
      async saveProfile({ name, avatar }) {
        await client.saveProfile.mutate({
          name,
          image: avatar ? await upload(avatar) : undefined,
        });
      },
      async finish({ skipped }) {
        await client.finish.mutate({ surface: "web", skipped });
      },
      signOut: () => {
        setShown(null);
        signOut();
      },
    };
  }, [client, signOut, resignInWithApple]);

  if (!shown || !ownedHere) return null;

  return (
    <Onboarding
      account={shown.account}
      surface="web"
      controller={controller}
      onDone={() => {
        setClosedFor(userId);
        setShown(null);
        onFinished?.();
      }}
    />
  );
}
