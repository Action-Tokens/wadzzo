import { Suspense } from "react";

import Page from "~/features/embeds/embeds-page";
import { CenteredSpinner } from "@wadzzo/ui/patterns/spinner";

export const metadata = { title: "Embed" };

export default function Route() {
  return (
    <Suspense fallback={<CenteredSpinner />}>
      <Page admin />
    </Suspense>
  );
}
