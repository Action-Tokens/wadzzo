import { Users } from "lucide-react";
import type { Metadata } from "next";

import { CreatorCard } from "~/components/creator/creator-card";
import { CreatorSearch, LoadMoreCreators } from "~/components/creator/creator-list";
import { serverApi } from "~/server/api/server";
import { EmptyState } from "@wadzzo/ui/poster/empty-state";
import { PageBody, PageHeader } from "@wadzzo/ui/poster/page-header";
import { platformBranding } from "@wadzzo/platform/branding";

export const metadata: Metadata = {
  title: "Creators",
  description: `Discover brands and creators on ${platformBranding.name} — follow them, collect their drops and join their memberships.`,
  alternates: { canonical: "/brands" },
};

export default async function CreatorsPage({ searchParams }: PageProps<"/brands">) {
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 80) || undefined : undefined;
  const first = await (await serverApi()).creator.list({ search: q, limit: 24 });

  return (
    <PageBody wide className="space-y-8">
      <PageHeader
        eyebrow="Discover"
        title="Creators"
        description="the brands and creators dropping stuff on wadzzo"
        actions={<CreatorSearch value={q} />}
      />
      {first.items.length === 0 ? (
        <EmptyState icon={Users} title="No creators found" description="Try a different name." />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {first.items.map((c) => (
              <CreatorCard key={c.id} creator={c} />
            ))}
          </div>
          {first.nextCursor && (
            <LoadMoreCreators key={q ?? ""} search={q} cursor={first.nextCursor} />
          )}
        </>
      )}
    </PageBody>
  );
}
