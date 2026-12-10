import { Suspense } from "react";

import EventFinderPage from "~/features/admin/event-finder-page";
import { CenteredSpinner } from "@wadzzo/ui/patterns/spinner";

export const metadata = { title: "Event finder" };

export default function Route() {
  return (
    <Suspense fallback={<CenteredSpinner />}>
      <EventFinderPage />
    </Suspense>
  );
}
