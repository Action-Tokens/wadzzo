import { Account, Keypair, type Transaction } from "@stellar/stellar-sdk";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

/**
 * A store item an admin makes for a brand (docs/assistant, "Admins acting for a brand"): the
 * brand's own item, issuer and copies, every cost paid by the platform's main account, the
 * brand's wallet never used. Stellar is stood in for; the database is real (HUNT_TEST_DATABASE_URL).
 */
const url = process.env.HUNT_TEST_DATABASE_URL;
const local = Boolean(url && /@(localhost|127\.0\.0\.1)[:/]/.test(url));
if (local) process.env.DATABASE_URL = url;

const mother = Keypair.random();
const brandKp = Keypair.random();
const storage = Keypair.random();
const submitted: Transaction[] = [];
/** Accounts on the stand-in ledger, with their XLM. */
const ledger = new Map<string, number>();

vi.mock("@wadzzo/auth", () => ({ getServerAuthSession: vi.fn() }));
vi.mock("@wadzzo/wallet/stellar", () => ({
  horizonServer: () => ({
    loadAccount: async (id: string) => {
      if (!ledger.has(id)) throw new Error("not found");
      return Object.assign(new Account(id, "100"), {
        balances: [{ asset_type: "native", balance: String(ledger.get(id)) }],
        subentry_count: 0,
      });
    },
    submitTransaction: async (tx: Transaction) => {
      submitted.push(tx);
      return { successful: true };
    },
    transactions: () => ({
      transaction: () => ({ call: async () => ({ successful: true }) }),
    }),
  }),
}));

describe.skipIf(!local)("a store item an admin makes for a brand", async () => {
  if (!local) return;
  vi.stubEnv("SKIP_ENV_VALIDATION", "1");
  vi.stubEnv("MOTHER_SECRET", mother.secret());
  vi.stubEnv("ISSUER_ENCRYPTION_KEY", "a".repeat(64));
  vi.stubEnv("NEXT_PUBLIC_HOME_DOMAIN", "test");

  const { db } = await import("@wadzzo/db/server");
  const { createItemPaidByPlatform } = await import("../server/stellar/creator-items");
  const { assistantSession } = await import("../assistant/run");
  const BRAND = brandKp.publicKey();

  const input = (code: string) => ({
    name: "Prize",
    description: "A prize",
    code,
    mediaType: "IMAGE" as const,
    mediaUrl: "https://bucket/p.png",
    thumbnail: "https://bucket/p.png",
    price: 0,
    priceUSD: 0,
    limit: 10,
    royaltyPercent: 0,
    mintNow: 5,
    privacy: "PUBLIC" as const,
  });

  beforeAll(async () => {
    await db.platform.createMany({
      data: [{ id: "wadzzo", name: "W", isRoot: true, webUrl: "x", brandUrl: "y" }],
      skipDuplicates: true,
    });
    await db.user.create({ data: { id: BRAND } });
    await db.creator.create({
      data: {
        id: BRAND,
        name: "Brand",
        storagePub: storage.publicKey(),
        storageSecret: storage.secret(),
        aprovalSend: true,
        approved: true,
        platformId: "wadzzo",
      } as never,
    });
    // Other test files add items with fixed ids (1, 2, …): number ours far from theirs.
    await db.$executeRawUnsafe(`SELECT setval(pg_get_serial_sequence('"Asset"', 'id'), 50000)`);
    ledger.set(mother.publicKey(), 1000);
    ledger.set(storage.publicKey(), 5);
    // The brand's wallet is on the ledger with nothing to spend: it must not be needed.
    ledger.set(BRAND, 0);
  });
  afterAll(() => db.$disconnect());

  it("makes the brand's item, every cost paid by the platform, the brand's wallet unused", async () => {
    const session = await assistantSession(db, BRAND);
    const made = await createItemPaidByPlatform(
      { db, platform: { id: "wadzzo" }, session: session! },
      input("PRIZE"),
      { actorId: "anAdmin" },
    );
    expect(made.status).toBe("SUCCESS");

    const asset = await db.asset.findUniqueOrThrow({ where: { id: made.assetId } });
    const issuer = await db.creatorIssuer.findUniqueOrThrow({ where: { creatorId: BRAND } });
    expect(asset).toMatchObject({ creatorId: BRAND, issuer: issuer.publicKey, mintedCount: 5 });

    const tx = submitted.at(-1)!;
    expect(tx.source).toBe(mother.publicKey());
    const sources = tx.operations.map((o) => o.source ?? tx.source);
    expect(sources).not.toContain(BRAND);
    // The platform pays: it opens the issuer and funds the storage reserve.
    const paidFromMother = tx.operations.filter(
      (o) => (o.source ?? tx.source) === mother.publicKey(),
    );
    expect(paidFromMother.map((o) => o.type)).toEqual(
      expect.arrayContaining(["createAccount", "payment"]),
    );
    expect(tx.signatures.length).toBeGreaterThanOrEqual(2);

    // The brand paid nothing; the Audit Log says the platform did, and how much.
    const row = await db.assetTransaction.findFirstOrThrow({ where: { assetId: made.assetId } });
    expect(row).toMatchObject({ method: "NONE", status: "SUCCESS", creatorId: BRAND });
    const log = await db.auditLog.findFirstOrThrow({
      where: { action: "item.paidByPlatform", entityId: String(made.assetId) },
    });
    expect(log.actorId).toBe("anAdmin");
    expect(log.meta).toMatchObject({ creatorId: BRAND, txHash: row.txHash });
  });

  it("is refused, with nothing made, when the platform can't pay", async () => {
    ledger.set(mother.publicKey(), 0);
    const session = await assistantSession(db, BRAND);
    await expect(
      createItemPaidByPlatform(
        { db, platform: { id: "wadzzo" }, session: session! },
        input("BROKE"),
        { actorId: "anAdmin" },
      ),
    ).rejects.toThrow(/platform/i);
    expect(await db.asset.count({ where: { code: "BROKE" } })).toBe(0);
    ledger.set(mother.publicKey(), 1000);
  });
});
