import { Suspense } from "react";

import { NeedsBrand } from "~/features/admin/brand-pages";
import Page from "~/features/embeds/embeds-page";
import { CenteredSpinner } from "@wadzzo/ui/patterns/spinner";

export const metadata = { title: "Embed" };

export default function Route() {
  return (
    <Suspense fallback={<CenteredSpinner />}>
      <NeedsBrand>
        <Page admin />
      </NeedsBrand>
    </Suspense>
  );
}
