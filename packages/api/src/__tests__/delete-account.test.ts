import type { Session } from "next-auth";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { TrpcContext } from "../context";

vi.mock("@wadzzo/auth", () => ({ getServerAuthSession: vi.fn() }));
vi.mock("@wadzzo/db/server", () => ({ db: {} }));
const { deleteLogin } = vi.hoisted(() => ({ deleteLogin: vi.fn(async (_: string) => true) }));
vi.mock("@wadzzo/wallet/server", () => ({ deleteFirebaseUserByEmail: deleteLogin }));

const { loadWallet } = vi.hoisted(() => ({ loadWallet: vi.fn() }));
vi.mock("@wadzzo/stellar/account", () => ({ StellarAccount: { load: loadWallet } }));

import { userRouter } from "../ar/routers/user";
import { deleteAccount } from "../shared/delete-account";
import { createCallerFactory } from "../trpc";

type Row = { email: string | null; contactEmail: string | null; creator?: { id: string } | null };

function fakeDb(user: Row | null, aliases: string[] = [], emailOwner: string | null = null) {
  const remove = vi.fn();
  const db = {
    user: {
      findUnique: vi.fn(async () => user),
      findFirst: vi.fn(async ({ where }: { where: { email: { equals: string } } }) =>
        where.email.equals === emailOwner ? { id: "GOTHER" } : null,
      ),
      delete: remove,
    },
    emailAlias: { findMany: vi.fn(async () => aliases.map((email) => ({ email }))) },
  } as unknown as TrpcContext["db"];
  return { db, remove };
}

const logins = () => deleteLogin.mock.calls.map(([email]) => email);

beforeEach(() => {
  deleteLogin.mockReset();
  deleteLogin.mockResolvedValue(true);
  loadWallet.mockReset();
  loadWallet.mockResolvedValue(null);
});

/** A wallet as Horizon reports it: tokens held, and XLM free to spend. */
const wallet = (tokens: string[], spendable: number) => ({
  balances: [
    ...tokens.map((balance) => ({ asset_type: "credit_alphanum12", balance })),
    { asset_type: "native", balance: "5.0000000" },
  ],
  spendableXlm: () => spendable,
});

describe("deleteAccount", () => {
  it("removes every login that opens the account, then the account", async () => {
    const { db, remove } = fakeDb({ email: "Hidden@relay.test", contactEmail: "me@real.test" }, [
      "joined@relay.test",
    ]);
    expect(await deleteAccount(db, "GME")).toBe(true);
    expect(logins()).toEqual(["hidden@relay.test", "me@real.test", "joined@relay.test"]);
    expect(remove).toHaveBeenCalledWith({ where: { id: "GME" } });
  });

  it("leaves a login another account signs in with", async () => {
    const { db } = fakeDb({ email: "a@x.test", contactEmail: "b@x.test" }, [], "b@x.test");
    await deleteAccount(db, "GME");
    expect(logins()).toEqual(["a@x.test"]);
  });

  it("removes a joined Hide My Email login even though its old empty account has it", async () => {
    const { db } = fakeDb({ email: "a@x.test", contactEmail: null }, ["r@x.test"], "r@x.test");
    await deleteAccount(db, "GME");
    expect(logins()).toEqual(["a@x.test", "r@x.test"]);
  });

  it("deletes a wallet account, which has no login", async () => {
    const { db, remove } = fakeDb({ email: null, contactEmail: null });
    expect(await deleteAccount(db, "GME")).toBe(true);
    expect(deleteLogin).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalledOnce();
  });

  it("keeps the account when a login can't be removed", async () => {
    deleteLogin.mockRejectedValue(new Error("Firebase is down"));
    const { db, remove } = fakeDb({ email: "a@x.test", contactEmail: null });
    await expect(deleteAccount(db, "GME")).rejects.toThrow("Firebase is down");
    expect(remove).not.toHaveBeenCalled();
  });

  it("says when there is no such account", async () => {
    const { db, remove } = fakeDb(null);
    expect(await deleteAccount(db, "GME")).toBe(false);
    expect(remove).not.toHaveBeenCalled();
  });
});

describe("user.deleteAccount", () => {
  const callerFor = (db: TrpcContext["db"], walletType = "google") =>
    createCallerFactory(userRouter)({
      session: { user: { id: "GME", walletType } } as Session,
      platform: { id: "wadzzo", isRoot: true } as TrpcContext["platform"],
      db,
    });

  it("deletes a fan's own account", async () => {
    const { db, remove } = fakeDb({ email: "a@x.test", contactEmail: null, creator: null });
    expect(await callerFor(db).deleteAccount()).toEqual({ deleted: true });
    expect(remove).toHaveBeenCalledWith({ where: { id: "GME" } });
  });

  it("refuses an account that runs a brand, and says who to email", async () => {
    const { db, remove } = fakeDb({
      email: "a@x.test",
      contactEmail: null,
      creator: { id: "GME" },
    });
    await expect(callerFor(db).deleteAccount()).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: expect.stringContaining("@") as string,
    });
    expect(deleteLogin).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  const fan = { email: "a@x.test", contactEmail: null, creator: null };

  it.each([
    ["a collectible or token", wallet(["1.0000000"], 0)],
    ["XLM to spend", wallet([], 3)],
  ])("refuses while a wallet we hold still has %s", async (_, held) => {
    loadWallet.mockResolvedValue(held);
    const { db, remove } = fakeDb(fan);
    await expect(callerFor(db).deleteAccount()).rejects.toThrow(/still holds/);
    expect(deleteLogin).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });

  it("goes ahead with emptied trustlines, reserves and small change", async () => {
    loadWallet.mockResolvedValue(wallet(["0.0000000"], 0.4));
    const { db, remove } = fakeDb(fan);
    await callerFor(db).deleteAccount();
    expect(remove).toHaveBeenCalledOnce();
  });

  it("doesn't look into a wallet its owner holds the key to", async () => {
    loadWallet.mockResolvedValue(wallet(["9"], 50));
    const { db, remove } = fakeDb(fan);
    await callerFor(db, "albedo").deleteAccount();
    expect(loadWallet).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalledOnce();
  });

  it("deletes nothing when the wallet can't be read", async () => {
    loadWallet.mockRejectedValue(new Error("Horizon is down"));
    const { db, remove } = fakeDb(fan);
    await expect(callerFor(db).deleteAccount()).rejects.toThrow();
    expect(deleteLogin).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
  });
});
