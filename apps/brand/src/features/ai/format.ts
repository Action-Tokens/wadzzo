import { CREDIT_MICRO_USD } from "@wadzzo/ai/catalog";

/** Credits for people: "0", "<0.01", "3.25", "48.6", "1,204". 1 credit = $0.001. */
export function fmtCredits(n: number) {
  if (n === 0) return "0";
  if (n < 0.01) return "<0.01";
  if (n < 10) return n.toFixed(2);
  if (n < 1000) return n.toFixed(1);
  return Math.round(n).toLocaleString();
}

/** The dollar value of some credits: "$0.0042", "$1.23". */
export function fmtUsd(credits: number) {
  const usd = (credits * CREDIT_MICRO_USD) / 1_000_000;
  if (usd === 0) return "$0";
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(2)}`;
}

/** Token counts: "840", "12.4k", "1.2M". */
export function fmtTokens(n: number) {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(1)}k`;
  return `${(n / 1_000_000).toFixed(1)}M`;
}

/** "5 h 12 min": time until the free uses come back (midnight UTC). */
export function untilUtcMidnight(now = new Date()) {
  const next = new Date(now);
  next.setUTCHours(24, 0, 0, 0);
  const mins = Math.max(1, Math.round((next.getTime() - now.getTime()) / 60_000));
  const h = Math.floor(mins / 60);
  return h ? `${h} h ${mins % 60} min` : `${mins} min`;
}

/** Where AI keys and models are managed (brands) and where usage is (admins: any brand). */
export const AI_PAGE = "/ai";
export const ADMIN_AI_PAGE = "/admin/ai";
export const AI_KEYS_HREF = `${AI_PAGE}?tab=keys`;
