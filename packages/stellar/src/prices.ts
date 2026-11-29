import axios from "axios";

import { AppError, ErrorCodes } from "@wadzzo/errors";
import { PLATFORM_ASSET, stellarNetwork, WADZZO_ASSET } from "@wadzzo/wallet/config";

/**
 * Exchange rates for quotes. Cached for a minute so a quote and the
 * transaction built right after it use the same numbers.
 */
const CACHE_TTL_MS = 60_000;
const REQUEST_TIMEOUT_MS = 8000;
/** USD per Wadzzo: fixed at one cent (100 Wadzzo = $1). Only Wadzzo, never other tokens. */
export const WADZZO_USD = 0.01;
/** USD per platform token on testnet for tokens other than Wadzzo (testnet has no market). */
const TESTNET_PLATFORM_USD = 0.5;

/** Stellar Expert's API; the network ("public" / "testnet") goes after it. */
export const STELLAR_EXPERT_API = "https://api.stellar.expert/explorer";

/**
 * Whether this deployment's platform token is the real Wadzzo: the same code and issuer as
 * NEXT_PUBLIC_WADZZO_ASSET_CODE / _ISSUER (a token can share the code with another issuer).
 */
export const isWadzzoPlatformAsset = () =>
  WADZZO_ASSET !== null &&
  PLATFORM_ASSET.code === WADZZO_ASSET.code &&
  PLATFORM_ASSET.issuer === WADZZO_ASSET.issuer;

const cache = new Map<string, { value: number; loadedAt: number }>();

/** Forget cached rates (tests). */
export const clearPriceCache = () => cache.clear();

async function cached(key: string, load: () => Promise<number>): Promise<number> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.loadedAt < CACHE_TTL_MS) return hit.value;

  const value = await load();
  cache.set(key, { value, loadedAt: Date.now() });
  return value;
}

const isUsablePrice = (price: unknown): price is number =>
  typeof price === "number" && Number.isFinite(price) && price > 0;

export type StellarExpertAsset = { asset: string; price?: number };

/**
 * One asset from Stellar Expert ("XLM" or "CODE-ISSUER"), or null when it doesn't list it.
 * Its per-asset endpoint (`/asset/<id>`) now answers 402 Payment Required, so this uses the
 * asset search, which still answers. Search ids end in "-1"/"-2" (the asset type) and include
 * lookalikes, so only the exact asset counts. Throws when Stellar Expert can't be reached.
 */
export async function stellarExpertAsset(
  asset: string,
  network: "public" | "testnet" = "public",
): Promise<StellarExpertAsset | null> {
  const { data } = await axios.get<{ _embedded?: { records?: StellarExpertAsset[] } }>(
    `${STELLAR_EXPERT_API}/${network}/asset`,
    { params: { search: asset, limit: 5 }, timeout: REQUEST_TIMEOUT_MS },
  );
  return (
    data._embedded?.records?.find(
      (r) => r.asset === asset || r.asset.replace(/-[12]$/, "") === asset,
    ) ?? null
  );
}

/** USD per asset on the public network from Stellar Expert; null when it lists no price. */
export async function stellarExpertUsd(asset: string): Promise<number | null> {
  const price = (await stellarExpertAsset(asset))?.price;
  return isUsablePrice(price) ? price : null;
}

/** USD per XLM: Stellar Expert, then Binance if that is down. */
export function xlmUsd(): Promise<number> {
  return cached("xlm", async () => {
    try {
      const price = await stellarExpertUsd("XLM");
      if (price !== null) return price;
    } catch {
      /* fall through to Binance */
    }

    try {
      const { data } = await axios.get<{ price: string }>(
        "https://api.binance.com/api/v3/avgPrice?symbol=XLMUSDT",
        { timeout: REQUEST_TIMEOUT_MS },
      );
      const price = Number.parseFloat(data.price);
      if (isUsablePrice(price)) return price;
    } catch (cause) {
      throw ratesUnavailable(cause);
    }
    throw ratesUnavailable();
  });
}

/**
 * USD per platform token. Wadzzo is fixed at $0.01. Other tokens use their Stellar Expert price
 * (an error when it has none); on testnet, which has no market, a fixed test price.
 */
export function platformUsd(): Promise<number> {
  if (isWadzzoPlatformAsset()) return Promise.resolve(WADZZO_USD);
  if (!stellarNetwork.isMainnet) return Promise.resolve(TESTNET_PLATFORM_USD);

  return cached("platform", async () => {
    let price: number | null;
    try {
      price = await stellarExpertUsd(`${PLATFORM_ASSET.code}-${PLATFORM_ASSET.issuer}`);
    } catch (cause) {
      throw ratesUnavailable(cause);
    }
    if (price === null) throw ratesUnavailable();
    return price;
  });
}

const ratesUnavailable = (cause?: unknown) =>
  new AppError(ErrorCodes.EXTERNAL_SERVICE_FAILED, {
    message: "Couldn't load exchange rates. Please try again in a moment.",
    cause,
  });

const roundUp = (value: number, decimals: number) =>
  Math.ceil(value * 10 ** decimals) / 10 ** decimals;

/** Platform tokens worth `xlm` XLM (rounded up so the payer never under-pays). */
export async function xlmToPlatform(xlm: number): Promise<number> {
  if (xlm <= 0) return 0;
  return roundUp((xlm * (await xlmUsd())) / (await platformUsd()), 2);
}

/** XLM worth `tokens` platform tokens (rounded up to the stroop). */
export async function platformToXlm(tokens: number): Promise<number> {
  if (tokens <= 0) return 0;
  return roundUp((tokens * (await platformUsd())) / (await xlmUsd()), 7);
}

/** USD worth `tokens` platform tokens (rounded up to the cent). */
export async function platformToUsd(tokens: number): Promise<number> {
  if (tokens <= 0) return 0;
  return roundUp(tokens * (await platformUsd()), 2);
}
