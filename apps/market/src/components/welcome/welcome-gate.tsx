"use client";

import { signOut, useSession } from "next-auth/react";

import { resignInWithCurrentApple } from "@wadzzo/wallet";
import { WelcomeGate as Gate } from "@wadzzo/welcome/gate";

import { api } from "~/utils/api";

const leave = () => void signOut({ callbackUrl: "/" });

/**
 * The welcome window after a first sign-in, once per account and shared with
 * the AR app and the mobile app (see `@wadzzo/welcome`).
 */
export function WelcomeGate() {
  const { data: session, status } = useSession();
  const utils = api.useUtils();
  return (
    <Gate
      userId={status === "authenticated" ? (session?.user.id ?? null) : null}
      client={utils.client.onboarding}
      signOut={leave}
      resignInWithApple={resignInWithCurrentApple}
      onFinished={() => void utils.invalidate()}
    />
  );
}
