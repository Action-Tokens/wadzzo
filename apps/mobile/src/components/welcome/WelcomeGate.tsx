import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";

import { api } from "~/lib/api/client";
import type { SessionUser } from "~/lib/api/types";
import { uploadProfileImage } from "~/lib/api/upload";
import { useSession } from "~/lib/auth/session";

import { Onboarding, type OnboardingAccount, type OnboardingController } from "./Onboarding";
import type { VerifyResult } from "./types";

/** `GET /me/onboarding`. */
type OnboardingState = { needed: boolean; termsVersion: string; account: OnboardingAccount };

/**
 * ── Onboarding gate ────────────────────────────────────────────────────────
 *
 * After sign-in, asks the server whether this account still has steps:
 * Hide My Email accounts must confirm a real email (no skip), and every
 * account gets the photo + name step once (Skip counts as done). Shows the
 * window over the whole app until it's finished; it never opens again after.
 *
 * Once shown it stays up until the finish, even when "continue as that
 * account" swaps the signed-in user mid-way.
 */
export function WelcomeGate({ paused }: { paused: boolean }) {
  const userId = useSession((s) => s.user?.id ?? null);
  const setSession = useSession((s) => s.setSession);
  const patchUser = useSession((s) => s.patchUser);
  const signOut = useSession((s) => s.signOut);
  const qc = useQueryClient();
  // `owners`: the user it was fetched for, plus the account joined mid-way.
  const [shown, setShown] = useState<{ owners: string[]; account: OnboardingAccount } | null>(
    null,
  );
  const [closedFor, setClosedFor] = useState<string | null>(null);
  const ownedHere = !!userId && !!shown?.owners.includes(userId);

  useEffect(() => {
    if (!userId || ownedHere || closedFor === userId) return;
    let live = true;
    api<OnboardingState>("/me/onboarding")
      .then((s) => {
        if (live && s.needed) setShown({ owners: [userId], account: s.account });
      })
      .catch(() => undefined); // offline: ask again on the next sign-in or launch
    return () => {
      live = false;
    };
  }, [userId, ownedHere, closedFor]);

  const controller = useMemo<OnboardingController>(
    () => ({
      async sendCode(email) {
        await api("/me/onboarding/email/code", { method: "POST", body: { email } });
      },

      verifyCode: (email, code) =>
        api<VerifyResult>("/me/onboarding/email/verify", {
          method: "POST",
          body: { email, code },
        }),

      async continueAsExisting() {
        const r = await api<{ token: string; user: SessionUser }>(
          "/me/onboarding/email/continue",
          { method: "POST" },
        );
        // Keep the window up for the joined account until the finish.
        setShown((s) => s && { ...s, owners: [...s.owners, r.user.id] });
        await setSession(r.token, r.user);
      },

      async saveProfile({ name, avatar }) {
        const image = avatar ? await uploadProfileImage(avatar, "avatar") : undefined;
        await api("/me/onboarding/profile", { method: "POST", body: { name, image } });
        patchUser({ ...(name ? { name } : {}), ...(image ? { image } : {}) });
      },

      async finish({ skipped }) {
        await api("/me/onboarding/finish", { method: "POST", body: { skipped } });
      },

      signOut: () => {
        setShown(null);
        void signOut();
      },
    }),
    [patchUser, setSession, signOut],
  );

  if (!shown || !ownedHere || paused) return null;

  return (
    <Onboarding
      account={shown.account}
      controller={controller}
      onDone={() => {
        setClosedFor(userId);
        setShown(null);
        void qc.invalidateQueries();
      }}
    />
  );
}
