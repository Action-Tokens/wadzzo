"use client";

import { Trash2 } from "lucide-react";
import { signOut } from "next-auth/react";
import { useState } from "react";
import { toast } from "react-hot-toast";

import { platformBranding } from "@wadzzo/platform/branding";
import { ArButton } from "~/components/ui/ArButton";
import { BottomSheet } from "~/components/ui/BottomSheet";
import { useRouter } from "~/lib/navigation";
import { api } from "~/utils/api";

/**
 * Profile → Delete account: the same type-DELETE step as the phone app's, on
 * the same server call. What is deleted and what is kept is spelled out in
 * `DeleteAccountInfo`, on the page behind it.
 */
export function DeleteAccountSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [typed, setTyped] = useState("");
  const [leaving, setLeaving] = useState(false);

  const remove = api.user.deleteAccount.useMutation({
    onSuccess: async () => {
      setLeaving(true);
      await signOut({ redirect: false });
      toast.success("Your account was deleted");
      void router.replace("/map");
    },
  });
  const busy = remove.isPending || leaving;

  const close = () => {
    if (busy) return;
    setTyped("");
    remove.reset();
    onClose();
  };

  return (
    <BottomSheet
      open={open}
      onClose={close}
      dismissible={!busy}
      labelledBy="delete-account-title"
      className="px-6 pt-5"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (confirmed(typed) && !busy) remove.mutate();
        }}
      >
        <h2 id="delete-account-title" className="font-hud text-ar-text text-[19px] font-bold">
          Delete your {platformBranding.name} account?
        </h2>
        <p className="text-ar-dim mt-2 text-[13px] leading-relaxed">
          This permanently removes your account: your collection, coins, follows, bounty entries and
          comments. Your sign-in is deleted too. This can&rsquo;t be undone.
        </p>
        <label className="mt-5 block">
          <span className="font-hud text-ar-faint text-[10.5px] font-bold tracking-[0.12em] uppercase">
            Type &ldquo;DELETE&rdquo; to confirm
          </span>
          <input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            disabled={busy}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            className="rounded-ar border-ar-line text-ar-text focus:border-ar-danger/70 mt-1 w-full border bg-white/[0.04] px-3 py-2.5 text-[16px] outline-hidden"
          />
        </label>
        {remove.error && (
          <p role="alert" className="text-ar-danger mt-3 text-[12.5px] leading-snug">
            {remove.error.message}
          </p>
        )}
        <div className="mt-4 space-y-2">
          <ArButton
            type="submit"
            variant="danger"
            size="lg"
            block
            icon={Trash2}
            busy={busy}
            disabled={!confirmed(typed)}
          >
            {busy ? "Deleting…" : "Delete forever"}
          </ArButton>
          <ArButton type="button" variant="ghost" block onClick={close} disabled={busy}>
            Keep my account
          </ArButton>
        </div>
      </form>
    </BottomSheet>
  );
}

const confirmed = (typed: string) => typed.trim().toUpperCase() === "DELETE";
