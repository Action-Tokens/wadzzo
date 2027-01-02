import { createContext, useContext } from "react";

import type { MuralStatus } from "@wadzzo/db";

import { api } from "~/utils/api";

/**
 * Who is reviewing: an admin (Admin › Mural review) or a brand (Creator › Mural review), which
 * sees its own platform's murals and can't move fans' coins (docs/mural-review). Each side asks
 * its own server functions; these hooks pick the right one.
 */
export const MuralAdminContext = createContext(false);
export const useMuralAdmin = () => useContext(MuralAdminContext);

const calm = { refetchOnWindowFocus: false };

export function useMuralCounts(admin: boolean) {
  const a = api.admin.murals.counts.useQuery(undefined, { ...calm, enabled: admin });
  const b = api.murals.counts.useQuery(undefined, { ...calm, enabled: !admin });
  return admin ? a : b;
}

export function useMuralList(admin: boolean, status: MuralStatus, enabled: boolean) {
  const a = api.admin.murals.list.useQuery({ status }, { ...calm, enabled: admin && enabled });
  const b = api.murals.list.useQuery({ status }, { ...calm, enabled: !admin && enabled });
  return admin ? a : b;
}

/** `full`: what only an admin sees of it — the people, scan spots, coins and Vision's notes. */
export function useMuralDetail(admin: boolean, id: string) {
  const a = api.admin.murals.byId.useQuery({ id }, { ...calm, enabled: admin });
  const b = api.murals.byId.useQuery({ id }, { ...calm, enabled: !admin });
  return { q: admin ? a : b, full: admin ? a.data : undefined };
}

export function useMuralRefresh(admin: boolean) {
  const utils = api.useUtils();
  return () => {
    const murals = admin ? utils.admin.murals : utils.murals;
    void murals.list.invalidate();
    void murals.counts.invalidate();
    void murals.byId.invalidate();
  };
}

export function useMuralDecide(admin: boolean) {
  const onSettled = useMuralRefresh(admin);
  const a = api.admin.murals.decide.useMutation({ onSettled });
  const b = api.murals.decide.useMutation({ onSettled });
  return admin ? a : b;
}

export function useMuralEdit(admin: boolean, onError: (e: { message: string }) => void) {
  const onSuccess = useMuralRefresh(admin);
  const a = api.admin.murals.edit.useMutation({ onSuccess, onError });
  const b = api.murals.edit.useMutation({ onSuccess, onError });
  return admin ? a : b;
}
