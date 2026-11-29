import axios from "axios";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearPriceCache,
  platformToUsd,
  platformToXlm,
  platformUsd,
  stellarExpertAsset,
  xlmToPlatform,
  xlmUsd,
} from "../prices";

vi.mock("axios");
// eslint-disable-next-line @typescript-eslint/unbound-method -- a mock, called without `this`
const get = vi.mocked(axios.get);

const WADZZO = {
  code: "Wadzzo",
  issuer: "GDEL52F3VNFTARVKRL5NYME54NMLGMRO7MU2ILDEGO2LBAUKKKBQYMV3",
};

// The platform token, the network and the Wadzzo token from env, changed per test.
type Token = { code: string; issuer: string };
const config = vi.hoisted(() => ({
  PLATFORM_ASSET: { code: "", issuer: "" } as Token,
  stellarNetwork: { isMainnet: true },
  WADZZO_ASSET: null as Token | null,
}));
vi.mock("@wadzzo/wallet/config", () => config);

/** A Stellar Expert asset search answer (ids end in "-1"/"-2", the asset type). */
const expert = (...records: { asset: string; price?: number }[]) => ({
  data: { _embedded: { records } },
});

beforeEach(() => {
  vi.resetAllMocks();
  clearPriceCache();
  config.PLATFORM_ASSET = { ...WADZZO };
  config.stellarNetwork = { isMainnet: true };
  config.WADZZO_ASSET = { ...WADZZO };
});

describe("stellarExpertAsset", () => {
  it("searches https://api.stellar.expert/explorer and takes only the exact asset", async () => {
    get.mockResolvedValue(
      expert({ asset: "XLD-GLOOK-1", price: 1.1 }, { asset: "USDC-GCIRCLE-1", price: 1 }),
    );
    expect(await stellarExpertAsset("USDC-GCIRCLE")).toEqual({ asset: "USDC-GCIRCLE-1", price: 1 });
    expect(get).toHaveBeenCalledWith("https://api.stellar.expert/explorer/public/asset", {
      params: { search: "USDC-GCIRCLE", limit: 5 },
      timeout: 8000,
    });

    get.mockResolvedValue(expert({ asset: "XLD-GLOOK-1", price: 1.1 }));
    expect(await stellarExpertAsset("XLM", "testnet")).toBeNull();
    expect(get).toHaveBeenLastCalledWith(
      "https://api.stellar.expert/explorer/testnet/asset",
      expect.anything(),
    );
  });
});

describe("xlmUsd", () => {
  it("uses Stellar Expert and caches the answer", async () => {
    get.mockResolvedValue(expert({ asset: "XLM", price: 0.12 }));
    expect(await xlmUsd()).toBe(0.12);
    expect(await xlmUsd()).toBe(0.12);
    expect(get).toHaveBeenCalledOnce();
  });

  it("falls back to Binance when Stellar Expert is down or has no price", async () => {
    get.mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce({ data: { price: "0.2" } });
    expect(await xlmUsd()).toBe(0.2);

    clearPriceCache();
    get
      .mockResolvedValueOnce(expert({ asset: "XLM", price: 0 }))
      .mockResolvedValueOnce({ data: { price: "0.3" } });
    expect(await xlmUsd()).toBe(0.3);
  });

  it("fails with an app error, never NaN, when no source works", async () => {
    get.mockRejectedValueOnce(new Error("down")).mockRejectedValueOnce(new Error("down too"));
    await expect(xlmUsd()).rejects.toMatchObject({ code: "EXTERNAL_SERVICE_FAILED" });

    clearPriceCache();
    get.mockResolvedValueOnce(expert()).mockResolvedValueOnce({ data: { price: "oops" } });
    await expect(xlmUsd()).rejects.toMatchObject({ code: "EXTERNAL_SERVICE_FAILED" });
  });
});

describe("platformUsd", () => {
  it("is $0.01 when the platform token is the Wadzzo token from env (100 Wadzzo = $1)", async () => {
    expect(await platformUsd()).toBe(0.01);

    clearPriceCache();
    const testnet = {
      code: "Wadzzo",
      issuer: "GBZQ5J7HUICIR46KWNPQMKDEEDEKKUWYE3YIZ4W7746Q3T5CKGRZB2VT",
    };
    config.stellarNetwork = { isMainnet: false };
    config.PLATFORM_ASSET = { ...testnet };
    config.WADZZO_ASSET = { ...testnet };
    expect(await platformUsd()).toBe(0.01);
    expect(get).not.toHaveBeenCalled();
  });

  it("checks the issuer too: another token called Wadzzo gets its own market price", async () => {
    const impostor = "GASDUCPKK6SHOYXMVFKF64BBSKNHIMBIMTWPEQGSZAKKPQMZMTOJ276Q";
    config.PLATFORM_ASSET = { code: "Wadzzo", issuer: impostor };
    get.mockResolvedValue(expert({ asset: `Wadzzo-${impostor}-2`, price: 0.003 }));
    expect(await platformUsd()).toBe(0.003);
  });

  it("gives no token the fixed price when env names no Wadzzo token", async () => {
    config.WADZZO_ASSET = null;
    get.mockResolvedValue(expert({ asset: `Wadzzo-${WADZZO.issuer}-2`, price: 0 }));
    await expect(platformUsd()).rejects.toMatchObject({ code: "EXTERNAL_SERVICE_FAILED" });
  });

  it("uses the market price for any other token, never Wadzzo's $0.01", async () => {
    config.PLATFORM_ASSET = { code: "BANDCOIN", issuer: "GBAND" };
    get.mockResolvedValue(expert({ asset: "BANDCOIN-GBAND-2", price: 0.0004 }));
    expect(await platformUsd()).toBe(0.0004);

    clearPriceCache();
    get.mockResolvedValue(expert());
    await expect(platformUsd()).rejects.toMatchObject({ code: "EXTERNAL_SERVICE_FAILED" });

    // On testnet (no market), a test price.
    clearPriceCache();
    config.stellarNetwork = { isMainnet: false };
    expect(await platformUsd()).toBe(0.5);
  });
});

describe("conversions (Wadzzo: $0.01)", () => {
  it("rounds up so a payer never under-pays", async () => {
    get.mockResolvedValue(expert({ asset: "XLM", price: 0.1 })); // 1 XLM = $0.10 = 10 Wadzzo
    expect(await xlmToPlatform(1)).toBe(10);
    expect(await xlmToPlatform(0.123)).toBe(1.23);
    expect(await platformToXlm(10)).toBe(1);
    expect(await platformToUsd(150)).toBe(1.5);
  });

  it("is zero for nothing", async () => {
    expect(await xlmToPlatform(0)).toBe(0);
    expect(await platformToXlm(-1)).toBe(0);
    expect(await platformToUsd(0)).toBe(0);
    expect(get).not.toHaveBeenCalled();
  });
});
