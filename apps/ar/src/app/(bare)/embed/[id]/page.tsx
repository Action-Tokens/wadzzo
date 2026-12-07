import type { Metadata } from "next";
import { cache } from "react";

import {
  decodePreview,
  normalizeConfig,
  brandOrigins,
  type EmbedConfig,
} from "@wadzzo/ar-core/embed/config";
import { embedMap } from "@wadzzo/api/ar/routers/maps";
import { db } from "@wadzzo/db/server";

import { EmbedClient } from "./EmbedClient";
import { platformBranding } from "@wadzzo/platform/branding";

/**
 * ── /embed/[id] ────────────────────────────────────────────────────────────
 *
 * The page inside a website's iframe. Settings come from the brand's saved
 * `MapEmbed` (or, for `/embed/preview?c=…`, from the brand portal's editor), read
 * on the server. The CSP `frame-ancestors` header — the domain allowlist — is
 * set by `src/proxy.ts`, so it goes out with the very first response.
 *
 * Nothing here signs anyone in: third-party iframes can't hold a session
 * reliably (Safari drops the cookies), so gated drops show locked, and every
 * action hands off to the AR app in a new tab.
 */
type Loaded = {
  config: EmbedConfig;
  previewOrigins?: string[];
  /** The custom map to show (null = Default), resolved here from the config. */
  customMap: { id: string; version: number; has3d: boolean } | null;
} | null;

const load = cache(async (id: string, c: string | undefined): Promise<Loaded> => {
  if (id === "preview") {
    const config = normalizeConfig(decodePreview(c) ?? {}, "preview");
    return { config, previewOrigins: brandOrigins(), customMap: await embedMap(db, { creatorId: config.creatorId }) };
  }
  const row = id ? await db.mapEmbed.findUnique({ where: { id } }) : null;
  if (!row?.enabled) return null;
  const config = normalizeConfig(row, row.id);
  return { config, customMap: await embedMap(db, { creatorId: config.creatorId }) };
});

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);

export async function generateMetadata({
  params,
  searchParams,
}: PageProps<"/embed/[id]">): Promise<Metadata> {
  const loaded = await load((await params).id, one((await searchParams).c));
  return {
    title: `${loaded?.config.name ?? "Map unavailable"} · ${platformBranding.name}`,
    robots: { index: false },
  };
}

export default async function EmbedPage({ params, searchParams }: PageProps<"/embed/[id]">) {
  const loaded = await load((await params).id, one((await searchParams).c));
  if (!loaded) {
    return (
      <div className="bg-ar-bg flex h-screen w-screen items-center justify-center p-6 text-center">
        <div>
          <p className="font-hud text-ar-dim text-[12px] font-semibold tracking-[0.16em] uppercase">
            Map unavailable
          </p>
          <p className="text-ar-faint mt-1 text-[12px]">
            This {platformBranding.name} map has been turned off or removed.
          </p>
        </div>
      </div>
    );
  }
  return (
    <EmbedClient
      initialConfig={loaded.config}
      previewOrigins={loaded.previewOrigins}
      customMap={loaded.customMap}
    />
  );
}
