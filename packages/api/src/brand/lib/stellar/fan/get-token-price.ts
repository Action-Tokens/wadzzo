import {
  isWadzzoPlatformAsset,
  stellarExpertUsd,
  WADZZO_USD,
  xlmUsd,
} from "@wadzzo/stellar/prices";
import { env } from "../../../../env";
import { networkPassphrase, PLATFORM_ASSET, stellarNetwork } from "@wadzzo/wallet/config";

/** USD per XLM (Stellar Expert, then Binance). */
export function getXlmUsdPrice(): Promise<number> {
  return xlmUsd();
}

export async function getXlmNumberForUSD(usd: number): Promise<number> {
  const xlmUsdPrice = await getXlmUsdPrice();
  const xlmNumber = usd / xlmUsdPrice;
  return xlmNumber;
}

export async function getPlatformAssetNumberForUSD(usd: number): Promise<number> {
  const xlmNumber = await getXlmNumberForUSD(usd);
  const tokenNumber = await getplatformAssetNumberForXLM(xlmNumber);
  return tokenNumber;
}

/** USD per XLM (Stellar Expert, then Binance). */
export function getXLMPrice(): Promise<number> {
  return xlmUsd();
}

/** USD per platform token: Wadzzo is fixed at $0.01; other tokens use their market price. */
export async function getAssetPrice(): Promise<number> {
  if (isWadzzoPlatformAsset()) return WADZZO_USD;
  try {
    const price = await stellarExpertUsd(`${PLATFORM_ASSET.code}-${PLATFORM_ASSET.issuer}`);
    return price ?? 0.00231;
  } catch (error) {
    console.error(`Error fetching ${PLATFORM_ASSET.code}  price:`, error);
    throw error;
  }
}

export async function getPlatformAssetPrice() {
  if (isWadzzoPlatformAsset()) return WADZZO_USD;
  if (stellarNetwork.isMainnet) return await getAssetPrice();
  else return 0.5;
}

export async function getplatformAssetNumberForXLM(xlm = 1.5) {
  const xlmPrice = await getXLMPrice();
  if (isWadzzoPlatformAsset()) return Math.ceil((xlm * xlmPrice) / WADZZO_USD);
  const price = await getPlatformAssetPrice();
  return Math.ceil((xlm * xlmPrice) / price);
}

// 5000 bandcoin
// 1 bandcoin = 0.0001 usd
// 1 xlm = 0.4 usd
// 1 bandcoin = 0.0001 / 0.4 = 0.00025 xlm
// 5000 bandcoin = 5000 * 0.00025 = 1.25 xlm

// -----Note-----
// amountOfPlatformAsset * priceOfPlatformAssetInUSD / priceOfXLMInUSD = amountOfXLM

export async function getXLMPriceByPlatformAsset(platformTokenToConvert: number) {
  const platformAssetPriceInUSD = await getAssetPrice();
  const xlmPriceInUSD = await getXLMPrice();
  // if (PLATFORM_ASSET.code.toLocaleLowerCase() === "Wadzzo".toLocaleLowerCase())
  //   return Math.ceil(xlm * xlmPrice * 100);

  return Math.ceil((platformAssetPriceInUSD / xlmPriceInUSD) * platformTokenToConvert);
}

export async function getPlatformTokenNumberForUSD(usd: number): Promise<number> {
  const platformAssetPrice = await getAssetPrice();
  const platformTokenNumber = usd / platformAssetPrice;
  return platformTokenNumber;
}

export async function getAssetToUSDCRate(): Promise<number> {
  try {
    const price = await stellarExpertUsd(
      "USDC-GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN",
    );
    return price ?? 0.000531;
  } catch (error) {
    console.error(
      `Error fetching USDC-GA5ZSEJYB37JRC5AVCIA5MOP4RHTM335X2KGX3IHOJAPP5RE34K4KZVN price:`,
      error,
    );
    throw error;
  }
}

export async function getAssetPriceByCoddenIssuer({
  code,
  issuer,
}: {
  code: string;
  issuer: string;
}): Promise<number> {
  try {
    return (await stellarExpertUsd(`${code}-${issuer}`)) ?? 0.01;
  } catch {
    return 0.01;
  }
}
