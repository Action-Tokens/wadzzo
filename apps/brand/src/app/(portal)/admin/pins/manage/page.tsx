import { Suspense } from "react";

import Page from "~/features/pins/list-view";
import { CenteredSpinner } from "@wadzzo/ui/patterns/spinner";

export const metadata = { title: "Pin management" };

export default function Route() {
  return (
    <Suspense fallback={<CenteredSpinner />}>
      <Page admin />
    </Suspense>
  );
}
