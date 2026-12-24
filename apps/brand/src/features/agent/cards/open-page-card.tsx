"use client";

import { ArrowRight } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { buttonVariants } from "@wadzzo/ui/poster/button";
import { isInternalHref, type AgentBlock } from "@wadzzo/agent-contract";
import type { LatLng } from "@wadzzo/geo/map-geometry";
import { cn } from "@wadzzo/ui/lib/cn";

import { useMapFormCard } from "~/features/pins/map-form-card";

import { handHuntSpots } from "../hunt-handoff";
import { mapPageFor } from "../placement";

type OpenPage = Extract<AgentBlock, { kind: "open_page" }>;

const NEW_HUNT = "/pins?hunt=new";

/**
 * A big button to a portal page the assistant suggests (only the portal's own pages). The new
 * hunt maker gets the places the brand tapped in this chat (`spots`) as its start and spots.
 */
export function OpenPageCard({ block, spots }: { block: OpenPage; spots?: LatLng[] }) {
  const pathname = usePathname();
  if (!isInternalHref(block.href)) return null;
  const newHunt = block.href === NEW_HUNT;

  return (
    <div className="space-y-1.5">
      <Link
        href={block.href}
        onClick={(e) => {
          if (!newHunt) return;
          handHuntSpots(spots ?? null);
          // Already on the map: it read its address when it opened, so open the maker here.
          if (!mapPageFor(pathname ?? "")) {
            e.preventDefault();
            useMapFormCard.getState().open({ kind: "hunt", id: null });
          }
        }}
        className={cn(buttonVariants({ size: "lg" }), "h-14 w-full text-base")}
      >
        {block.label} <ArrowRight />
      </Link>
      {block.note && <p className="text-muted-foreground px-1 text-xs">{block.note}</p>}
    </div>
  );
}
