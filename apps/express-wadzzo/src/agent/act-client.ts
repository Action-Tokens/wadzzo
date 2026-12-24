// src/agent/act-client.ts
//
// The brand app's private doorway to the brand's own portal functions (POST /api/agent/act,
// docs/assistant). Every call names this run's job, so the brand app checks it is a live chat
// of the brand itself before doing anything, and runs everything as that brand.

import { db } from "../lib/db";
import { env } from "../lib/env";
import type { CardField } from "@wadzzo/agent-contract";

import type { Run } from "./run";

export type FoundAction = {
  id: string;
  kind: "read" | "change";
  title: string;
  danger: boolean;
  page?: string;
};
/** A change to confirm on a card; `wallet`: the brand's wallet signs it, in their browser. */
export type ChangeRef = { id: string; title: string; danger: boolean; wallet?: boolean };

/** A reply that wasn't 200: `status` says why (400 bad input, 403 not allowed, 404 not listed). */
export class ActError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function baseUrl(run: Run): Promise<string> {
  if (env.AGENT_ACTION_URL) return env.AGENT_ACTION_URL;
  const platform = await db.platform.findUnique({
    where: { id: run.brand.platformId },
    select: { brandUrl: true },
  });
  if (!platform?.brandUrl) throw new ActError(503, "The brand app's address isn't known.");
  return platform.brandUrl;
}

export function actClient(run: Run) {
  const post = async <T>(body: Record<string, unknown>): Promise<T> => {
    const secret = env.AGENT_ACTION_SECRET;
    if (!secret) throw new ActError(503, "The assistant's actions aren't set up.");
    const url = new URL("/api/agent/act", await baseUrl(run)).toString();
    const res = await fetch(url, {
      method: "POST",
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body: JSON.stringify({ jobId: run.jobId, ...body }),
      signal: AbortSignal.timeout(30_000),
    });
    const reply = (await res.json().catch(() => ({}))) as { error?: string } & T;
    if (!res.ok) throw new ActError(res.status, reply.error ?? `The brand app said ${res.status}.`);
    return reply;
  };
  return {
    find: (what: string) => post<{ actions: FoundAction[] }>({ op: "find", what }),
    shape: (id: string) => post<{ input: object }>({ op: "shape", id }),
    run: (id: string, input: unknown) =>
      post<{ data?: unknown; change?: ChangeRef; fields?: CardField[]; input?: unknown }>({
        op: "run",
        id,
        input,
      }),
  };
}
