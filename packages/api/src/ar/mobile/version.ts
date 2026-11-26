import { db } from "@wadzzo/db/server";
import { AppError, ErrorCodes } from "@wadzzo/errors";

import { HttpError } from "./http";

/**
 * ── App versions (force update) ────────────────────────────────────────────
 *
 * Versions are A.B.C (+ the store build number). Against the release a phone
 * should be on:
 *   behind in A or B            → "force": full-screen "Update ready", sign-in kept
 *   behind in C or build number → "suggest": the dismissible toast
 *   the release is marked force → any older build is "force"
 *
 * Releases are published by a Wadzzo admin (brand portal › Admin › App
 * releases → the `AppRelease` table), per platform and channel:
 *   store: the App Store / Google Play
 *   beta:  TestFlight / Play testing
 * A phone that's ahead of the store release is a tester's, so it's compared
 * with the newest beta release instead and sent to TestFlight.
 *
 * With no store release set for iOS, the App Store's own live version (its
 * public lookup API) stands in, so the prompts work before anyone sets one.
 */
const BUNDLE_ID = "com.thebillboardapp.wadzzo";
const LOOKUP_URL = `https://itunes.apple.com/lookup?bundleId=${BUNDLE_ID}&country=us`;
const DEFAULT_URL = {
  ios: { store: "https://apps.apple.com/us/app/wadzzo/id1639649037", beta: "itms-beta://" },
  android: {
    store: `https://play.google.com/store/apps/details?id=${BUNDLE_ID}`,
    beta: `https://play.google.com/apps/testing/${BUNDLE_ID}`,
  },
} as const;
const LOOKUP_CACHE_MS = 15 * 60_000;
const ADMIN_CACHE_MS = 60_000;

export type AppPlatform = "ios" | "android";
export type AppChannel = "store" | "beta";
type Version = [number, number, number];
export type Release = {
  version: Version;
  build: number | null;
  notes: string[];
  url: string;
  force: boolean;
};
export type Installed = { version: Version; build: number | null };
export type UpdateKind = "force" | "suggest" | "none";

export function parseVersion(raw: string | null | undefined): Version | null {
  const m = /^\s*(\d+)\.(\d+)(?:\.(\d+))?/.exec(raw ?? "");
  return m ? [Number(m[1]), Number(m[2]), Number(m[3] ?? 0)] : null;
}

const parseBuild = (raw: string | null | undefined) => {
  const n = Number(raw);
  return raw && Number.isInteger(n) && n >= 0 ? n : null;
};

const asPlatform = (raw: string | null | undefined): AppPlatform =>
  raw === "android" ? "android" : "ios";

const cmp = (a: Version, b: Version) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

/** "force" when `current` is behind `latest` in A or B, "suggest" when only in C. */
export function updateKind(current: Version, latest: Version): UpdateKind {
  if (cmp(current, latest) >= 0) return "none";
  return current[0] < latest[0] || (current[0] === latest[0] && current[1] < latest[1])
    ? "force"
    : "suggest";
}

/** How far `installed` is behind `release`, build number and `force` included. */
export function kindFor(installed: Installed, release: Release): UpdateKind {
  let kind = updateKind(installed.version, release.version);
  if (
    kind === "none" &&
    cmp(installed.version, release.version) === 0 &&
    release.build != null &&
    installed.build != null &&
    installed.build < release.build
  ) {
    kind = "suggest";
  }
  return kind !== "none" && release.force ? "force" : kind;
}

/**
 * The release this phone should be compared with: the store's, or the beta
 * one when the phone is ahead of the store (a tester's build), or when no
 * store release is known at all.
 */
export function pickRelease(
  installed: Installed,
  store: Release | null,
  beta: Release | null,
): { channel: AppChannel; release: Release } | null {
  const ahead = store ? cmp(installed.version, store.version) > 0 : true;
  if (ahead) return beta ? { channel: "beta", release: beta } : null;
  return store ? { channel: "store", release: store } : null;
}

/** The first three bullet lines of the store's release notes, without the bullets. */
export function notesFrom(releaseNotes: string | undefined): string[] {
  return (releaseNotes ?? "")
    .split("\n")
    .map((line) => line.replace(/^\s*[•\-*·]\s*/, "").trim())
    .filter((line) => line && !/:\s*$/.test(line))
    .slice(0, 3);
}

// ── Admin-published releases ───────────────────────────────────────────────

let adminCache: { at: number; rows: Map<string, Release> } | null = null;

/** Newest release per platform + channel, cached for a minute. */
async function adminReleases(): Promise<Map<string, Release>> {
  if (adminCache && Date.now() - adminCache.at < ADMIN_CACHE_MS) return adminCache.rows;
  const rows = new Map<string, Release>();
  try {
    const latest = await db.appRelease.findMany({
      distinct: ["platform", "channel"],
      orderBy: [{ platform: "asc" }, { channel: "asc" }, { createdAt: "desc" }],
    });
    for (const r of latest) {
      const version = parseVersion(r.version);
      const platform = asPlatform(r.platform);
      const channel: AppChannel = r.channel === "beta" ? "beta" : "store";
      if (!version) continue;
      rows.set(`${platform}:${channel}`, {
        version,
        build: r.build,
        notes: r.notes.slice(0, 3),
        url: r.url ?? DEFAULT_URL[platform][channel],
        force: r.force,
      });
    }
  } catch (e) {
    // e.g. the table isn't in this database yet: fall back, never block.
    console.warn("[app version] couldn't read AppRelease", e);
  }
  adminCache = { at: Date.now(), rows };
  return rows;
}

// ── The App Store's live version (iOS fallback) ───────────────────────────

let lookupCache: { at: number; release: Release | null } | null = null;
let inflight: Promise<Release | null> | null = null;

/** The live App Store release, cached for 15 minutes; null when Apple can't be reached. */
export async function appStoreRelease(): Promise<Release | null> {
  if (lookupCache && Date.now() - lookupCache.at < LOOKUP_CACHE_MS) return lookupCache.release;
  inflight ??= (async () => {
    try {
      const res = await fetch(LOOKUP_URL, { signal: AbortSignal.timeout(4000) });
      if (!res.ok) {
        throw new AppError(ErrorCodes.EXTERNAL_SERVICE_FAILED, {
          message: `App Store lookup answered ${res.status}`,
        });
      }
      const data = (await res.json()) as {
        results?: { version?: string; releaseNotes?: string }[];
      };
      const hit = data.results?.[0];
      const version = parseVersion(hit?.version);
      const release: Release | null = version
        ? {
            version,
            build: null,
            notes: notesFrom(hit?.releaseNotes),
            url: DEFAULT_URL.ios.store,
            force: false,
          }
        : null;
      lookupCache = { at: Date.now(), release };
      return release;
    } catch (e) {
      console.warn("[app version] App Store lookup failed", e);
      // Keep the last good answer; try again in a minute.
      const release = lookupCache?.release ?? null;
      lookupCache = { at: Date.now() - LOOKUP_CACHE_MS + 60_000, release };
      return release;
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

async function releasesFor(platform: AppPlatform) {
  const admin = await adminReleases();
  const store =
    admin.get(`${platform}:store`) ?? (platform === "ios" ? await appStoreRelease() : null);
  return { store, beta: admin.get(`${platform}:beta`) ?? null };
}

/** Drops the cached admin releases (after an admin publishes one in this process). */
export function forgetAppReleases() {
  adminCache = null;
}

// ── What the app sees ─────────────────────────────────────────────────────

export async function appVersionInfo(input: {
  platform: string | undefined;
  version: string | undefined;
  build: string | undefined;
}) {
  const platform = asPlatform(input.platform);
  const { store, beta } = await releasesFor(platform);
  const version = parseVersion(input.version);
  const installed: Installed | null = version
    ? { version, build: parseBuild(input.build) }
    : null;
  const picked = installed
    ? pickRelease(installed, store, beta)
    : store
      ? { channel: "store" as const, release: store }
      : null;

  return {
    latest: picked ? picked.release.version.join(".") : null,
    build: picked?.release.build ?? null,
    channel: picked?.channel ?? "store",
    update: picked && installed ? kindFor(installed, picked.release) : ("none" as const),
    notes: picked?.release.notes ?? [],
    storeUrl: picked?.release.url ?? DEFAULT_URL[platform].store,
  };
}

/**
 * Builds that send `X-App-Version` and must update get 426, which the app
 * answers with the "Update ready" screen. Builds that don't send it (every
 * build before the update check) are never refused.
 */
export async function assertAppVersion(req: Request) {
  const version = parseVersion(req.headers.get("x-app-version"));
  if (!version) return;
  const installed = { version, build: parseBuild(req.headers.get("x-app-build")) };
  const { store, beta } = await releasesFor(asPlatform(req.headers.get("x-app-platform")));
  const picked = pickRelease(installed, store, beta);
  if (picked && kindFor(installed, picked.release) === "force") {
    throw new HttpError(426, "UPGRADE_REQUIRED", "Update the app to keep going");
  }
}
