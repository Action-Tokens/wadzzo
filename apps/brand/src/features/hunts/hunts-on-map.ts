import { huntSections } from "@wadzzo/geo/hunt-paper";
import type { HuntMap } from "@wadzzo/schemas/hunt";

/** What the brand map needs of a saved hunt (`maps.hunt.list`). */
export type HuntOnMap = {
  id: string;
  title: string;
  coverImage: string | null;
  map: HuntMap | null;
  /** In order; `id` is the pin the spot is (null: an old trail's own pin). */
  spots: { id: string | null; lat: number; lng: number }[];
};

/**
 * Every saved hunt as the brand map draws it (docs/hunts): the dashed line from its start through
 * its spots, each spot a numbered puzzle piece (the last one the end), and the plain pins under
 * its spots to hide. The hunt open in the hunt maker (`openId`) is left to the maker.
 */
export function huntsOnMap(hunts: HuntOnMap[], openId: string | null) {
  const sections: [number, number][][] = [];
  const starts: { huntId: string; title: string; lat: number; lng: number }[] = [];
  const spots: {
    huntId: string;
    title: string;
    index: number;
    end: boolean;
    count: number;
    cover: string | null;
    lat: number;
    lng: number;
  }[] = [];
  const spotPins = new Set<string>();
  for (const h of hunts) {
    if (h.id === openId || !h.spots.length) continue;
    const start = h.map?.start;
    if (start) {
      sections.push(...huntSections(start, h.spots, h.map?.bends ?? []));
      starts.push({ huntId: h.id, title: h.title, lat: start.lat, lng: start.lng });
    }
    h.spots.forEach((s, i) => {
      if (s.id) spotPins.add(s.id);
      spots.push({
        huntId: h.id,
        title: h.title,
        index: i,
        end: i === h.spots.length - 1,
        count: h.spots.length,
        cover: h.coverImage,
        lat: s.lat,
        lng: s.lng,
      });
    });
  }
  return { sections, starts, spots, spotPins };
}

/**
 * The picture inside a hunt's puzzle pieces: the hunt's cover (each piece shows its part), else
 * the brand's picture, else the platform logo.
 */
export function piecePicture(
  cover: string | null | undefined,
  brand: string | null | undefined,
  platformLogo: string,
): string {
  // An empty address is no picture either, so `||`, not `??`.
  // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
  return cover || brand || platformLogo;
}
