/**
 * Runs the brand's own portal functions for the assistant (docs/assistant): only catalogue
 * entries, as the person chatting, with the pages' own checks; results pass the privacy filter.
 */
import type { Session } from "next-auth";
import { TRPCError } from "@trpc/server";
import { z } from "zod";

import type { Db } from "@wadzzo/db";
import { AppError, ErrorCodes } from "@wadzzo/errors";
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
 * Whether this chat may use the brand's portal functions: only the brand itself, never an admin
 * (admins pass every brand's ownership checks) and never someone acting for another brand.
 */
export async function mayUseEngine(
  db: Db,
  who: { userId: string; creatorId: string },
): Promise<boolean> {
  if (who.userId !== who.creatorId) return false;
  const admin = await db.admin.findUnique({ where: { id: who.userId }, select: { id: true } });
  return !admin;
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

/** Problems with `input` for a catalogue function, in plain words; null when it is fine. */
export async function checkInput(id: string, input: unknown): Promise<string | null> {
  if (!entry(id)) throw notAvailable();
  const shape = (await procedures())[id]?._def.inputs?.[0];
  if (!shape) return null;
  const parsed = await shape.safeParseAsync(input);
  if (parsed.success) return null;
  return parsed.error.issues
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
    const result = await (fn as (i: unknown) => Promise<unknown>)(input);
    return { data: trimLists(hideFanIdentity(result)) };
  } catch (err) {
    if (err instanceof TRPCError && err.code === "BAD_REQUEST")
      throw new AppError(ErrorCodes.VALIDATION_FAILED, { message: err.message });
    throw err;
  }
}
