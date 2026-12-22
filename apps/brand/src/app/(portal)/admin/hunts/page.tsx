import type { Metadata } from "next";

import HuntReviewPage from "~/features/admin/hunts-page";

export const metadata: Metadata = { title: "Hunt review" };

export default function Page() {
  return <HuntReviewPage />;
}
