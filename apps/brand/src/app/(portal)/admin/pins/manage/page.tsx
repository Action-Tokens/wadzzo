import { Suspense } from "react";

import { NeedsBrand } from "~/features/admin/brand-pages";
import Page from "~/features/pins/list-view";
import { CenteredSpinner } from "@wadzzo/ui/patterns/spinner";

export const metadata = { title: "Pin management" };

export default function Route() {
  return (
    <Suspense fallback={<CenteredSpinner />}>
      <NeedsBrand>
        <Page admin />
      </NeedsBrand>
    </Suspense>
  );
}
