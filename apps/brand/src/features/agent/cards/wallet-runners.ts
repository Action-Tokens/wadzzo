"use client";

import { useCreateItem, type CreateItemStep } from "~/features/stores/use-create-item";
import type { RouterInputs } from "~/utils/api";

import { itemReport, type WalletRunner } from "./wallet-report";

export { walletStepLabel, type WalletReport } from "./wallet-report";

/**
 * Assistant changes the brand's wallet signs (catalogue entries marked `wallet`, docs/assistant):
 * the card runs them here with the forms' own routines, then reports back with
 * `agent.finishInBrowser`. The server never runs them.
 */

/** The runners, by catalogue id, and the step the running one is at. */
export function useWalletRunners(): {
  runners: Record<string, WalletRunner>;
  step: CreateItemStep;
} {
  const item = useCreateItem();
  return {
    runners: {
      "fan.item.create": async (input) => {
        const i = input as RouterInputs["fan"]["item"]["create"];
        return itemReport(i, await item.create(i));
      },
    },
    step: item.step,
  };
}
