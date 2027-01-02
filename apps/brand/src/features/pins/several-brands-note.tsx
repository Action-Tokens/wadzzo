import { Copy } from "lucide-react";

import { MAX_COPIES } from "~/store/admin-brands";
import type { ActingBrand } from "~/ui/form-card";

/** More brands than one change can be made for (the server refuses it too). */
export const tooManyBrands = (brands: ActingBrand[] | undefined) =>
  (brands?.length ?? 0) > MAX_COPIES;

/** On a form for several brands: that each gets its own copy, and what such a copy can't have. */
export function SeveralBrandsNote({
  brands,
  what,
}: {
  brands: ActingBrand[];
  what: "pin" | "hotspot";
}) {
  const names = brands.slice(0, 4).map((b) => b.name);
  const more = brands.length - names.length;
  if (tooManyBrands(brands))
    return (
      <p role="alert" className="border-warning/40 bg-warning/10 rounded-lg border p-3 text-xs">
        {brands.length} brands are selected. Choose up to {MAX_COPIES} to make a {what} for them
        all.
      </p>
    );
  return (
    <p className="bg-muted text-muted-foreground flex gap-2 rounded-lg p-3 text-xs">
      <Copy className="text-primary mt-0.5 size-3.5 shrink-0" />
      <span>
        One copy each for{" "}
        <strong className="text-foreground">
          {names.join(", ")}
          {more > 0 && ` and ${more} more`}
        </strong>
        . To use a brand&apos;s own tokens, tiers, shapes or layers, choose just that brand.
      </span>
    </p>
  );
}
