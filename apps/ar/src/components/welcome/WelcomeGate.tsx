"use client";

import { useSession } from "next-auth/react";

import { resignInWithCurrentApple } from "@wadzzo/wallet";
import { WelcomeGate as Gate } from "@wadzzo/welcome/gate";

import { useAuth } from "~/lib/ar/store";
import { api } from "~/utils/api";

/** The welcome window over the phone frame, once per account (see `@wadzzo/welcome`). */
export function WelcomeGate() {
  const { data: session, status } = useSession();
  const signOut = useAuth((s) => s.signOut);
  const utils = api.useUtils();
  return (
    <Gate
      userId={status === "authenticated" ? (session?.user.id ?? null) : null}
      client={utils.client.onboarding}
      signOut={signOut}
      resignInWithApple={resignInWithCurrentApple}
      onFinished={() => void utils.invalidate()}
    />
  );
}
