import { getServerAuthSession } from "@wadzzo/auth";
import { db } from "@wadzzo/db/server";

import { jobQueue } from "../lib/jobs";
import { isFinished, isOwnMapStyleJob, mapAiState, type MapAiState } from "../lib/map-ai-state";

/**
 * GET /api/map-ai/:jobId/events: an Ask AI run's progress as server-sent events. Each change to
 * its steps, partial result or status is sent as one `data:` line (MapAiState JSON), as soon as
 * the worker writes it, until the run finishes. Only the person who asked can watch it.
 *
 * The stream ends after OPEN_MS (serverless functions have a time limit); the browser's
 * EventSource then reconnects by itself (`retry`) and gets the current state first.
 */

/** How often the job is read for changes. */
const TICK_MS = 400;
const OPEN_MS = 50_000;
/** A comment line now and then, so proxies don't close a quiet stream. */
const PING_MS = 15_000;

type Params = { params: Promise<{ jobId: string }> };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function GET(req: Request, { params }: Params) {
  const { jobId } = await params;
  const userId = (await getServerAuthSession())?.user.id;
  if (!userId) return new Response("Sign in to continue.", { status: 401 });

  const queue = jobQueue(db);
  const read = async (): Promise<MapAiState | null> => {
    const job = await queue.poll(jobId).catch(() => null);
    return job && isOwnMapStyleJob(job, userId) ? mapAiState(job) : null;
  };
  const first = await read();
  if (!first) return new Response("Job not found", { status: 404 });

  const text = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (s: string) => controller.enqueue(text.encode(s));
      const until = Date.now() + OPEN_MS;
      let state: MapAiState | null = first;
      let last = "";
      let quietSince = Date.now();
      try {
        send("retry: 500\n\n");
        while (state && !req.signal.aborted) {
          const json = JSON.stringify(state);
          if (json !== last) {
            send(`data: ${json}\n\n`);
            last = json;
            quietSince = Date.now();
          } else if (Date.now() - quietSince > PING_MS) {
            send(": ping\n\n");
            quietSince = Date.now();
          }
          if (isFinished(state.status) || Date.now() > until) break;
          await sleep(TICK_MS);
          state = await read();
        }
      } catch {
        // The browser went away (enqueue on a closed stream) or the read failed: just stop.
      }
      try {
        controller.close();
      } catch {
        // Already closed.
      }
    },
  });
  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      // Don't let a proxy (nginx) hold the events back.
      "x-accel-buffering": "no",
    },
  });
}
