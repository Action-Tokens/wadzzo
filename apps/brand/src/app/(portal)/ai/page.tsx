import { Suspense } from "react";

import { CenteredSpinner } from "@wadzzo/ui/patterns/spinner";
import { AiPage } from "~/features/ai/ai-page";

export const metadata = { title: "AI & credits" };

export default function Route() {
  return (
    <Suspense fallback={<CenteredSpinner />}>
      <AiPage scope="brand" />
    </Suspense>
  );
}
