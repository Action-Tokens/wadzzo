import type { ReactNode } from "react";

import { AdminBrandPages } from "~/features/admin/brand-pages";

export default function Layout({ children }: { children: ReactNode }) {
  return <AdminBrandPages>{children}</AdminBrandPages>;
}
