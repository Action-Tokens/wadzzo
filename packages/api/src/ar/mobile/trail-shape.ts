import type { FanHunt } from "../routers/hunts";

/**
 * A hunt as `/api/mobile/v1/trails…` has always answered (docs/hunts): hunts used to be called
 * trails, and app builds already on phones ask for them that way. Never change these keys; new
 * things go on the `/hunts…` routes.
 */
export function toMobileTrail(h: FanHunt) {
  return {
    id: h.id,
    title: h.title,
    description: h.description,
    coverImage: h.coverImage,
    // Hunts are walked; the key stays for app builds already on phones.
    mode: "WALK",
    order: h.order,
    color: null as string | null,
    path: h.path,
    distanceMetres: h.distanceMetres,
    estMinutes: h.estMinutes,
    layerId: null as string | null,
    bounds: h.bounds,
    endDate: h.endDate,
    brand: h.brand,
    runners: h.runners,
    stops: h.spots.map((s) => ({ ...s, required: true, autoCollect: false })),
    progress: { ...h.progress, requiredDone: h.progress.done, requiredTotal: h.progress.total },
    run: h.run,
    reward: h.reward,
  };
}
