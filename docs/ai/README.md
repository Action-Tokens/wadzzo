# AI providers, keys and usage

Every AI feature in the brand portal and the worker goes through `packages/ai` (`@wadzzo/ai`).
It works with OpenAI and Gemini, picks the key for each call, and logs every call's tokens and
cost.

## Which key a call uses

1. **Admins** always use the platform's keys (`OPENAI_API_KEY`, `GEMINI_API_KEY`) with no daily
   limit. They can choose provider and model per kind of work on the AI & credits page.
2. **Brands with their own key** (AI & credits → Keys & models) use it first, with the provider and
   model they chose for that kind of work. If they made no choice, the first key that can do the
   work is used, with its default model.
3. If the brand's key is rejected or out of credits, the key is marked (shown in Settings and in
   the usage pill) and the call moves to the **free daily allowance** on the platform's key.
   A marked key is tried again after 30 minutes, or right away after "Test".
4. **Brands without a working key** get the free allowance: `AI_FREE_DAILY_TEXT` (default 50)
   and `AI_FREE_DAILY_IMAGE` (default 10) uses per UTC day, on `AI_FREE_PROVIDER` (default
   `openai`). A use is given back when the call fails.
5. When the free uses are gone, the call fails with `AI_LIMIT_REACHED`. The portal shows the
   message with an **Add API key** button (`/ai?tab=keys`).

The public widget chat runs on the platform's key without a limit and is logged as "Widget
visitor".

### Kinds of work (slots)

| Slot  | Used for                                                               |
| ----- | ---------------------------------------------------------------------- |
| text  | Form filling, writing, enhance description, hunts, tags, widget, agent |
| image | AI images, pin silhouettes                                             |
| map   | Ask AI in the map editor (plan, edit, look)                            |

Web search (tags) uses whichever provider the brand chose for text.

### Gemini in the map editor

The map editor needs long structured answers with many edits. Gemini is not offered for the
`map` slot until it passes a test run: run several real Ask AI requests (plan → edits → look)
on a Gemini model and compare the edits that pass the style checks with OpenAI's. When it is
good enough, add the model to `CURATED.gemini.map` in `packages/ai/src/catalog.ts`.

## Jobs (map editor and map agent)

The map agent is now the brand assistant: see docs/assistant for what it can do and the brand
portal functions it may use.

The portal decides the route before it queues a job (`withAiJob` → `routeForJob`): the brand's
own key, or one free use taken now. The job payload carries the route (`ai`: source, provider,
model; never a key). The worker reads the brand's key itself (so it needs the same
`AI_KEYS_ENCRYPTION_KEY`) and, if the key is rejected mid-run, moves to the platform once,
taking a free use. Jobs queued before this change run on the platform's default model.

## Usage and credits

Every call writes a row to `AiUsage`: who asked, which brand, platform, operation, provider,
model, own or platform key, tokens (input, cached, output, reasoning), images, cost, time taken,
status and error, and the job or map. Cost is in micro-USD from the price table in
`packages/ai/src/prices.ts` (override or extend with `AI_PRICES_JSON`, USD per 1M tokens).
Models without a known price are logged at cost 0.

**1 credit = $0.001** of provider cost.

The usage pill (next to AI buttons and in the map editor's Ask AI panel) shows what the work
runs on ("Your OpenAI key" or "8 free uses left") and today's credits. Its popover shows today
and 30-day totals, usage by feature, and the recent calls. Admins can switch it to any brand on
their platform.

## Settings

| Variable                                                 | Where             | Notes                                          |
| -------------------------------------------------------- | ----------------- | ---------------------------------------------- |
| `OPENAI_API_KEY`                                         | brand app, worker | Platform key                                   |
| `GEMINI_API_KEY`                                         | brand app, worker | Optional platform key                          |
| `AI_KEYS_ENCRYPTION_KEY`                                 | brand app, worker | **Same value in both.** `openssl rand -hex 32` |
| `AI_FREE_DAILY_TEXT`, `AI_FREE_DAILY_IMAGE`              | brand app, worker | Free uses per day (50, 10)                     |
| `AI_FREE_PROVIDER`                                       | brand app, worker | `openai` or `gemini`                           |
| `OPENAI_TEXT_MODEL`, `OPENAI_IMAGE_MODEL`, `AGENT_MODEL` | both              | Platform default models                        |
| `GEMINI_TEXT_MODEL`, `GEMINI_IMAGE_MODEL`                | brand app, worker | Gemini defaults                                |
| `AI_PRICES_JSON`                                         | brand app, worker | Extra or corrected prices                      |

Without `AI_KEYS_ENCRYPTION_KEY`, brands can't save keys and everyone uses the free allowance.
Changing it makes saved keys unreadable (brands must save them again).

## Database

Three tables: `AiUsage`, `AiProviderKey`, `AiModelChoice`. Apply
`packages/db/prisma/sql/2026-12-10-ai-providers.sql` to each database before deploying.
