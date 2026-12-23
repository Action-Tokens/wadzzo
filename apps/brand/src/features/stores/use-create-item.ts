"use client";

import { useSession } from "next-auth/react";
import { useState } from "react";
import toast from "react-hot-toast";

import { signAndSubmitTransaction } from "@wadzzo/wallet";
import { WalletType } from "@wadzzo/wallet/shared";

import { api, type RouterInputs } from "~/utils/api";

export type CreateItemStep = "idle" | "creating" | "signing" | "confirming";

/**
 * Creates a store item: the server makes it, the wallet signs the issuer transaction when one is
 * needed, then the server confirms it. Used by the Store's New item page and the hunt's reward
 * step. Resolves to the new item's id, or null when it wasn't created (the reason is toasted and
 * an unsigned transaction is cancelled).
 */
export function useCreateItem() {
  const session = useSession();
  const walletType = session.data?.user.walletType ?? WalletType.none;
  const create = api.fan.item.create.useMutation();
  const confirm = api.fan.item.confirm.useMutation();
  const cancel = api.fan.item.cancel.useMutation();
  const [step, setStep] = useState<CreateItemStep>("idle");

  const run = async (input: RouterInputs["fan"]["item"]["create"]): Promise<number | null> => {
    setStep("creating");
    try {
      const res = await create.mutateAsync(input);
      if (res.txId && res.xdr) {
        setStep("signing");
        const signed = await signAndSubmitTransaction({
          xdr: res.xdr,
          publicKey: session.data?.user.id,
          walletType,
        }).catch(() => false);
        if (!signed) {
          await cancel.mutateAsync({ txId: res.txId }).catch(() => undefined);
          toast.error("The transaction wasn't signed, so the item wasn't created.");
          return null;
        }
        setStep("confirming");
        const result = await confirm.mutateAsync({ txId: res.txId });
        if (result.status === "FAILED") {
          toast.error("The transaction failed on Stellar, so the item wasn't created.");
          return null;
        }
      }
      return res.assetId;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't create the item");
      return null;
    } finally {
      setStep("idle");
    }
  };

  return { create: run, step };
}
