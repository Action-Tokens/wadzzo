import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  verifyLoginChallenge: vi.fn(),
  verifyFirebaseIdToken: vi.fn(),
  getOrCreateFirebaseUserFromApple: vi.fn(),
  axiosGet: vi.fn(),
  signInWithEmailAndPassword: vi.fn(),
  sendEmailVerification: vi.fn(),
  branding: { auth: { requireEmailVerification: true } },
  db: {
    user: {
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    emailAlias: { findUnique: vi.fn() },
  },
}));

vi.mock("axios", () => ({ default: { get: mocks.axiosGet } }));
vi.mock("firebase/auth", () => ({
  sendEmailVerification: mocks.sendEmailVerification,
  signInWithEmailAndPassword: mocks.signInWithEmailAndPassword,
}));
vi.mock("@wadzzo/platform/branding", () => ({ platformBranding: mocks.branding }));
vi.mock("@albedo-link/signature-verification", () => ({ verifyMessageSignature: () => false }));
vi.mock("@wadzzo/db/server", () => ({ db: mocks.db }));
vi.mock("@wadzzo/platform/server", () => ({
  getCurrentPlatform: () => Promise.resolve({ id: "wadzzo" }),
  getPlatformSlug: () => "wadzzo",
  recordUserPlatform: vi.fn(),
}));
vi.mock("@wadzzo/wallet/firebase", () => ({ firebaseAuth: {} }));
vi.mock("@wadzzo/wallet/server", () => ({
  getOrCreateFirebaseUserFromApple: mocks.getOrCreateFirebaseUserFromApple,
  verifyFirebaseIdToken: mocks.verifyFirebaseIdToken,
  verifyLoginChallenge: mocks.verifyLoginChallenge,
}));

import { authorizeCredentials, defaultName } from "../authorize-credentials";

const PUBLIC_KEY = "G".padEnd(56, "A");

beforeEach(() => {
  vi.resetAllMocks();
  mocks.branding.auth.requireEmailVerification = true;
  mocks.db.user.findUnique.mockResolvedValue({ id: PUBLIC_KEY, email: "x@x.com" });
  mocks.axiosGet.mockResolvedValue({
    data: { publicKey: PUBLIC_KEY, extra: { isAccActive: true } },
  });
});

describe("authorizeCredentials: email and password", () => {
  const credential = { walletType: "emailPass", email: "x@x.com", password: "password-1" };

  it("turns an unverified account away, and sends the verification email again", async () => {
    mocks.signInWithEmailAndPassword.mockResolvedValue({
      user: { uid: "u1", emailVerified: false },
    });
    const error = await authorizeCredentials(credential).catch((e: unknown) => e);
    expect(error).toMatchObject({ code: "WALLET_AUTH_FAILED" });
    expect((error as Error).message).toContain("unverified-email");
    expect(mocks.sendEmailVerification).toHaveBeenCalledTimes(1);
  });

  it("signs a verified account in", async () => {
    mocks.signInWithEmailAndPassword.mockResolvedValue({
      user: { uid: "u1", emailVerified: true },
    });
    await expect(authorizeCredentials(credential)).resolves.toMatchObject({
      emailVerified: true,
    });
    expect(mocks.sendEmailVerification).not.toHaveBeenCalled();
  });

  it("lets an unverified account in, as verified, where the platform doesn't require it", async () => {
    mocks.branding.auth.requireEmailVerification = false;
    mocks.signInWithEmailAndPassword.mockResolvedValue({
      user: { uid: "u1", emailVerified: false },
    });
    await expect(authorizeCredentials(credential)).resolves.toMatchObject({
      id: PUBLIC_KEY,
      emailVerified: true,
    });
    expect(mocks.sendEmailVerification).not.toHaveBeenCalled();
  });
});

describe("authorizeCredentials", () => {
  it("rejects input that isn't a known credential, before touching anything", async () => {
    await expect(authorizeCredentials({})).rejects.toMatchObject({ code: "WALLET_AUTH_FAILED" });
    await expect(authorizeCredentials(undefined)).rejects.toMatchObject({
      code: "WALLET_AUTH_FAILED",
    });
    await expect(
      authorizeCredentials({ walletType: "frieghter", pubkey: PUBLIC_KEY }),
    ).rejects.toMatchObject({ code: "WALLET_AUTH_FAILED" });
    expect(mocks.verifyLoginChallenge).not.toHaveBeenCalled();
  });

  it("signs a wallet in only when the challenge verifies", async () => {
    mocks.verifyLoginChallenge.mockReturnValue(true);
    const user = await authorizeCredentials({
      walletType: "frieghter",
      pubkey: PUBLIC_KEY,
      signedXDR: "AAAA",
    });
    expect(user).toMatchObject({ id: PUBLIC_KEY, walletType: "frieghter" });
    expect(mocks.verifyLoginChallenge).toHaveBeenCalledWith({ publicKey: PUBLIC_KEY, xdr: "AAAA" });

    mocks.verifyLoginChallenge.mockReturnValue(false);
    await expect(
      authorizeCredentials({ walletType: "frieghter", pubkey: PUBLIC_KEY, signedXDR: "AAAA" }),
    ).rejects.toMatchObject({ code: "WALLET_AUTH_FAILED" });
  });

  it("gives the Apple account the email Apple vouched for, not the one the client sent", async () => {
    mocks.getOrCreateFirebaseUserFromApple.mockResolvedValue({
      uid: "apple-owner",
      email: "owner@x.com",
    });

    const user = await authorizeCredentials({
      walletType: "apple",
      appleToken: "apple-token",
      email: "victim@x.com",
    });

    expect(mocks.getOrCreateFirebaseUserFromApple).toHaveBeenCalledWith("apple-token");
    expect(mocks.axiosGet.mock.calls[0]?.[1]).toMatchObject({
      params: { uid: "apple-owner", email: "owner@x.com" },
    });
    expect(user).toMatchObject({ email: "owner@x.com", walletType: "apple" });
  });

  it("signs a Hide My Email login joined to another account into that account", async () => {
    mocks.getOrCreateFirebaseUserFromApple.mockResolvedValue({
      uid: "apple-relay",
      email: "Abc123@privaterelay.appleid.com",
    });
    mocks.db.emailAlias.findUnique.mockResolvedValue({
      user: { id: "GREAL", name: "Real", email: "real@x.com", image: null },
    });

    const user = await authorizeCredentials({
      walletType: "apple",
      appleToken: "apple-token",
      email: "client-sent@x.com",
    });

    expect(mocks.db.emailAlias.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { email: "abc123@privaterelay.appleid.com" } }),
    );
    // No new custodial account is asked for: the joined account's own one signs.
    expect(mocks.axiosGet).not.toHaveBeenCalled();
    expect(user).toMatchObject({ id: "GREAL", email: "real@x.com", walletType: "apple" });
  });

  it("returns null for an Apple credential with no token at all", async () => {
    await expect(
      authorizeCredentials({ walletType: "apple", email: "a@x.com" }),
    ).resolves.toBeNull();
  });
});

describe("defaultName (a new account's name)", () => {
  const key = "GABCDEFGHIJKLMNOPQRSTUVWXYZ234567ABCDEFGHIJKLMNOPQRSTWXYZ";
  it("is the part of the email before the @", () => {
    expect(defaultName(key, "sam.lee@gmail.com")).toBe("sam.lee");
  });
  it("is the wallet's first 4…last 4 without an email", () => {
    expect(defaultName(key, undefined)).toBe("GABC...WXYZ");
    expect(defaultName(key, null)).toBe("GABC...WXYZ");
  });
  it("is the wallet's first 4…last 4 for a hidden Apple email", () => {
    expect(defaultName(key, "x7k2qd9pmt@privaterelay.appleid.com")).toBe("GABC...WXYZ");
  });
});

describe("one person, one account: the email a Hide My Email account confirmed", () => {
  const HIDDEN = {
    id: "GHIDDEN",
    name: "Sam",
    email: "x7k2@privaterelay.appleid.com",
    image: null,
  };
  /** No account signs in with sam@gmail.com; the hidden one confirmed it. */
  const confirmedByHidden = () =>
    mocks.db.user.findFirst.mockImplementation(({ where }: { where: Record<string, unknown> }) =>
      Promise.resolve("contactEmail" in where ? HIDDEN : null),
    );

  it("Google with that email opens the Hide My Email account", async () => {
    confirmedByHidden();
    mocks.verifyFirebaseIdToken.mockResolvedValue({
      uid: "g1",
      email: "sam@gmail.com",
      email_verified: true,
    });
    const user = await authorizeCredentials({
      walletType: "google",
      token: "t",
      email: "sam@gmail.com",
    });
    expect(user).toMatchObject({ id: "GHIDDEN", email: HIDDEN.email, walletType: "google" });
    // No second wallet is made.
    expect(mocks.axiosGet).not.toHaveBeenCalled();
    expect(mocks.db.user.create).not.toHaveBeenCalled();
  });

  it("email + password with that (verified) email opens it too", async () => {
    confirmedByHidden();
    mocks.signInWithEmailAndPassword.mockResolvedValue({
      user: { uid: "e1", email: "sam@gmail.com", emailVerified: true },
    });
    const user = await authorizeCredentials({
      walletType: "emailPass",
      email: "sam@gmail.com",
      password: "password-1",
    });
    expect(user).toMatchObject({ id: "GHIDDEN" });
  });

  it("Apple with that email shared (not hidden) opens it too", async () => {
    confirmedByHidden();
    mocks.getOrCreateFirebaseUserFromApple.mockResolvedValue({
      uid: "a1",
      email: "sam@gmail.com",
      emailVerified: true,
    });
    const user = await authorizeCredentials({
      walletType: "apple",
      appleToken: "apple-token",
      email: "sam@gmail.com",
    });
    expect(user).toMatchObject({ id: "GHIDDEN", walletType: "apple" });
  });

  it("trusts only the email the provider verified, never the one the client sent", async () => {
    confirmedByHidden();
    mocks.verifyFirebaseIdToken.mockResolvedValue({
      uid: "g2",
      email: "attacker@gmail.com",
      email_verified: true,
    });
    mocks.db.user.findFirst.mockImplementation(({ where }: { where: Record<string, unknown> }) =>
      Promise.resolve(
        "contactEmail" in where && JSON.stringify(where).includes("sam@gmail.com") ? HIDDEN : null,
      ),
    );
    const user = await authorizeCredentials({
      walletType: "google",
      token: "t",
      email: "sam@gmail.com",
    });
    expect(user?.id).not.toBe("GHIDDEN");
  });

  it("an unverified email + password account can't take it over", async () => {
    mocks.branding.auth.requireEmailVerification = false; // e.g. Clinton County
    confirmedByHidden();
    mocks.signInWithEmailAndPassword.mockResolvedValue({
      user: { uid: "e2", email: "sam@gmail.com", emailVerified: false },
    });
    const user = await authorizeCredentials({
      walletType: "emailPass",
      email: "sam@gmail.com",
      password: "password-1",
    });
    expect(user?.id).not.toBe("GHIDDEN");
  });

  it("keeps the account that already signs in with the email, if there is one", async () => {
    mocks.db.user.findFirst.mockImplementation(({ where }: { where: Record<string, unknown> }) =>
      Promise.resolve("contactEmail" in where ? HIDDEN : { id: PUBLIC_KEY }),
    );
    mocks.verifyFirebaseIdToken.mockResolvedValue({
      uid: "g3",
      email: "sam@gmail.com",
      email_verified: true,
    });
    const user = await authorizeCredentials({
      walletType: "google",
      token: "t",
      email: "sam@gmail.com",
    });
    expect(user?.id).toBe(PUBLIC_KEY);
  });
});

describe("Apple sign-in with a Firebase token (web re-sign-in after joining)", () => {
  it("opens the joined account by the token's hidden email", async () => {
    mocks.verifyFirebaseIdToken.mockResolvedValue({
      uid: "f1",
      email: "x7k2@privaterelay.appleid.com",
      email_verified: true,
    });
    mocks.db.emailAlias.findUnique.mockResolvedValue({
      user: { id: "GSAM", name: "Sam", email: "sam@gmail.com", image: null },
    });
    const user = await authorizeCredentials({
      walletType: "apple",
      token: "firebase-token",
      email: "x7k2@privaterelay.appleid.com",
    });
    expect(user).toMatchObject({ id: "GSAM", email: "sam@gmail.com" });
  });

  it("ignores a hidden address the client sent that isn't the token's", async () => {
    mocks.verifyFirebaseIdToken.mockResolvedValue({
      uid: "attacker",
      email: "attacker@privaterelay.appleid.com",
      email_verified: true,
    });
    mocks.db.emailAlias.findUnique.mockImplementation(({ where }: { where: { email: string } }) =>
      Promise.resolve(
        where.email === "victim@privaterelay.appleid.com"
          ? { user: { id: "GVICTIM", name: "V", email: "v@gmail.com", image: null } }
          : null,
      ),
    );
    const user = await authorizeCredentials({
      walletType: "apple",
      token: "firebase-token",
      email: "victim@privaterelay.appleid.com",
    });
    expect(user?.id).not.toBe("GVICTIM");
  });
});
