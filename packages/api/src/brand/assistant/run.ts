/**
 * Runs the brand's own portal functions for the assistant (docs/assistant): only catalogue
 * entries, as the person chatting, with the pages' own checks; results pass the privacy filter.
 */
import type { Session } from "next-auth";
import { TRPCError } from "@trpc/server";
import { z } from "zod";

import type { Db } from "@wadzzo/db";
import { AppError, ErrorCodes } from "@wadzzo/errors";
import { canAdminPlatform } from "@wadzzo/platform/scope";
import { WalletType } from "@wadzzo/wallet/shared";

import type { TrpcContext } from "../../context";
import { entry } from "./catalogue";
import { hideFanIdentity, trimLists } from "./privacy";

/** The person's session, as the portal would have it (like an AI connection's, `mcpSession`). */
export async function assistantSession(
  db: Db,
  userId: string,
  walletType?: string,
): Promise<Session | null> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, email: true, image: true, emailVerified: true },
  });
  if (!user) return null;
  const known = Object.values(WalletType) as string[];
  return {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      image: user.image,
      walletType: (walletType && known.includes(walletType)
        ? walletType
        : WalletType.none) as WalletType,
      emailVerified: Boolean(user.emailVerified),
    },
    // NextAuth's Session type requires it; nothing reads it.
    expires: "9999-12-31T23:59:59.000Z",
  };
}

/**
 * Whether this chat may use the brand's portal functions: the brand itself, or an admin of the
 * brand's platform acting for it (root admins: every platform). They always run as the brand
 * (`engineSession`), so never on a brand that is an admin account: that session would carry admin
 * powers, which pass every brand's ownership checks (an admin's own brand included).
 */
export async function mayUseEngine(
  db: Db,
  who: { userId: string; creatorId: string },
): Promise<boolean> {
  const [brandIsAdmin, brand, admin] = await Promise.all([
    db.admin.findUnique({ where: { id: who.creatorId }, select: { id: true } }),
    db.creator.findUnique({ where: { id: who.creatorId }, select: { platformId: true } }),
    who.userId === who.creatorId
      ? null
      : db.admin.findUnique({
          where: { id: who.userId },
          select: { platformId: true, platform: { select: { isRoot: true } } },
        }),
  ]);
  if (brandIsAdmin || !brand) return false;
  if (who.userId === who.creatorId) return true;
  return Boolean(admin && canAdminPlatform(admin, { id: brand.platformId, isRoot: false }));
}

/**
 * The session the brand's functions run with: always the brand's own, so they act only on it,
 * also when an admin is the one chatting. The wallet type only when the brand itself chats.
 */
export function engineSession(
  db: Db,
  who: { userId: string; creatorId: string },
  walletType?: string,
): Promise<Session | null> {
  return assistantSession(db, who.creatorId, who.userId === who.creatorId ? walletType : undefined);
}

type Procedure = { _def: { type: string; inputs?: z.ZodType[] } };

async function procedures(): Promise<Record<string, Procedure>> {
  // Loaded when used: the agent router imports this file, and this needs the whole router.
  const { appRouter } = await import("../router");
  return (appRouter as unknown as { _def: { procedures: Record<string, Procedure> } })._def
    .procedures;
}

/** JSON Schema of a catalogue function's input ({} when it takes none), for the AI. */
export async function inputShape(id: string): Promise<object> {
  if (!entry(id)) throw notAvailable();
  const input = (await procedures())[id]?._def.inputs?.[0];
  if (!input) return {};
  const { $schema: _drop, ...shape } = z.toJSONSchema(input, {
    unrepresentable: "any",
    io: "input",
  }) as Record<string, unknown>;
  return shape;
}

/** The schema under optional/nullable/default wrappers. */
function bare(schema: z.ZodType): z.ZodType {
  let s = schema;
  while (s instanceof z.ZodOptional || s instanceof z.ZodNullable || s instanceof z.ZodDefault)
    s = s.unwrap() as z.ZodType;
  return s;
}

/**
 * Turns date text into dates where the function wants a plain `z.date()`: the AI and the card
 * send JSON, and a direct call doesn't turn text into dates the way the portal's link does.
 */
export function withDates(schema: z.ZodType, value: unknown): unknown {
  const s = bare(schema);
  if (s instanceof z.ZodDate) {
    if (typeof value !== "string") return value;
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? value : d;
  }
  if (s instanceof z.ZodObject && value && typeof value === "object" && !Array.isArray(value)) {
    const shape = s.shape as Record<string, z.ZodType>;
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, shape[k] ? withDates(shape[k], v) : v]),
    );
  }
  if (s instanceof z.ZodArray && Array.isArray(value))
    return value.map((v) => withDates(s.element as z.ZodType, v));
  return value;
}

async function inputSchema(id: string): Promise<z.ZodType | undefined> {
  return (await procedures())[id]?._def.inputs?.[0];
}

/**
 * Problems with `input` for a catalogue function, in plain words; null when it is fine.
 * `asked`: the card's boxes, which the chat asks the person about: their problems don't count
 * yet (the full check runs again on confirm).
 */
export async function checkInput(
  id: string,
  input: unknown,
  asked: string[] = [],
): Promise<string | null> {
  if (!entry(id)) throw notAvailable();
  const shape = await inputSchema(id);
  if (!shape) return null;
  const parsed = await shape.safeParseAsync(withDates(shape, input));
  if (parsed.success) return null;
  const issues = parsed.error.issues.filter(
    (i) => !(typeof i.path[0] === "string" && asked.includes(i.path[0])),
  );
  if (!issues.length) return null;
  return issues
    .map((i) => (i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message))
    .join("; ");
}

const notAvailable = () =>
  new AppError(ErrorCodes.VALIDATION_FAILED, { message: "This action isn't available any more." });

/** Runs a catalogue function as the context's person; a change only when `allowChange`. */
export async function runCatalogue(
  ctx: TrpcContext,
  id: string,
  input: unknown,
  opts: { allowChange: boolean },
): Promise<{ data: unknown }> {
  const e = entry(id);
  if (!e) throw notAvailable();
  if (e.kind === "change" && !opts.allowChange)
    throw new AppError(ErrorCodes.VALIDATION_FAILED, {
      message: "Changes need the brand to confirm them first.",
    });

  const { appRouter } = await import("../router");
  const { createCallerFactory } = await import("../trpc");
  let fn: unknown = createCallerFactory(appRouter)(ctx);
  for (const part of id.split(".")) fn = (fn as Record<string, unknown>)[part];
  try {
    const schema = await inputSchema(id);
    const result = await (fn as (i: unknown) => Promise<unknown>)(
      schema ? withDates(schema, input) : input,
    );
    return { data: trimLists(hideFanIdentity(result)) };
  } catch (err) {
    if (err instanceof TRPCError && err.code === "BAD_REQUEST")
      throw new AppError(ErrorCodes.VALIDATION_FAILED, { message: err.message });
    throw err;
  }
}
