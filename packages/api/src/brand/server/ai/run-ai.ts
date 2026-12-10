import { db } from "@wadzzo/db/server";
import {
  freeDailyLimit,
  freeUsesLeft,
  keyUsable,
  listKeys,
  platformProviders,
  providerServes,
  refundJobRoute,
  routeForJob,
  runAi,
  SLOTS,
  type AiCall,
  type JobAiRoute,
  type Provider,
  type Slot,
} from "@wadzzo/ai";
import { canAdminPlatform, getCurrentPlatform } from "@wadzzo/platform/server";

/**
 * The brand portal's way into @wadzzo/ai: works out who is asking (admins use the platform's keys,
 * unlimited; brands use their own key, else their free daily allowance), then runs the call
 * and logs its usage.
 */

/** An admin of this deployment's platform (root-platform admins count everywhere). */
export async function isAiAdmin(userId: string) {
  const [admin, platform] = await Promise.all([
    db.admin.findUnique({
      where: { id: userId },
      select: { platformId: true, platform: { select: { isRoot: true } } },
    }),
    getCurrentPlatform(),
  ]);
  return Boolean(admin && canAdminPlatform(admin, platform));
}

export type AiWho = {
  /** The signed-in person. */
  userId: string;
  /** The brand an admin is acting for (billing only; admins always use platform keys). */
  creatorId?: string | null;
  mapId?: string | null;
};

async function request(who: AiWho, slot: Slot, operation: string) {
  const [isAdmin, platform] = await Promise.all([isAiAdmin(who.userId), getCurrentPlatform()]);
  return {
    userId: who.userId,
    isAdmin,
    slot,
    operation,
    creatorId: who.creatorId ?? null,
    platformId: platform.id,
    mapId: who.mapId ?? null,
  };
}

/**
 * Run an AI feature: `work` gets the resolved provider, model and key (use chatModel,
 * generateImage or webSearchText from @wadzzo/ai with it). Throws AI_LIMIT_REACHED when a brand
 * without a working key has no free uses left today.
 */
export async function withAi<T>(
  who: AiWho,
  slot: Slot,
  operation: string,
  work: (ai: AiCall) => Promise<T>,
): Promise<T> {
  return runAi(db, await request(who, slot, operation), work);
}

/**
 * For AI that runs in the worker: decide the key before queueing (taking a free use when it's
 * the platform's), pass the route to `enqueue` to put in the job's payload, and give the free use
 * back if queueing fails.
 */
export async function withAiJob<T>(
  who: AiWho,
  slot: Slot,
  operation: string,
  enqueue: (route: JobAiRoute) => Promise<T>,
  /** `free`: no free use is taken (running a plan the person already used one for). */
  opts: { free?: boolean } = {},
): Promise<T> {
  const route = await routeForJob(db, await request(who, slot, operation), opts);
  try {
    return await enqueue(route);
  } catch (e) {
    await refundJobRoute(db, who.userId, slot, route, opts);
    throw e;
  }
}

/**
 * What the usage pill and the AI buttons show: unlimited (admin), else the free uses left today
 * and which slots run on the brand's own key.
 */
export async function aiStatus(userId: string) {
  const limit = freeDailyLimit();
  if (await isAiAdmin(userId))
    return {
      unlimited: true as const,
      text: null,
      image: null,
      limit,
      ownKey: { text: null, image: null, map: null } as Record<Slot, Provider | null>,
      failingKeys: [] as { provider: Provider; status: string }[],
      platformProviders: platformProviders(),
    };
  const [left, keys] = await Promise.all([freeUsesLeft(db, userId), listKeys(db, userId)]);
  const ownKey = Object.fromEntries(
    SLOTS.map((slot) => [
      slot,
      keys.find((k) => providerServes(k.provider, slot) && keyUsable(k))?.provider ?? null,
    ]),
  ) as Record<Slot, Provider | null>;
  return {
    unlimited: false as const,
    text: left.text,
    image: left.image,
    limit,
    ownKey,
    failingKeys: keys
      .filter((k) => k.status !== "ok")
      .map((k) => ({ provider: k.provider, status: k.status })),
    platformProviders: platformProviders(),
  };
}

/**
 * AI for anonymous visitors (the public widget chat): the platform's keys, not counted against
 * anyone's allowance (as before), still logged as "anonymous".
 */
export async function withPlatformAi<T>(
  slot: Slot,
  operation: string,
  work: (ai: AiCall) => Promise<T>,
): Promise<T> {
  const platform = await getCurrentPlatform();
  return runAi(
    db,
    { userId: "anonymous", isAdmin: true, slot, operation, creatorId: null, platformId: platform.id },
    work,
  );
}
