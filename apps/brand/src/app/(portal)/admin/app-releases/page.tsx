import { Suspense } from "react";

import Page from "~/features/admin/app-releases-page";
import { SuperAdminOnly } from "~/features/admin/super-admin-only";
import { CenteredSpinner } from "@wadzzo/ui/patterns/spinner";

export const metadata = { title: "App releases" };

export default function Route() {
  return (
    <Suspense fallback={<CenteredSpinner />}>
      <SuperAdminOnly>
        <Page />
      </SuperAdminOnly>
    </Suspense>
  );
}
