/** Words for the layer dialog (docs/layers), kept apart from the UI so they can be tested. */

type Design = { id: string; published: boolean } | null;

/** The dialog's "Map design" line: add one, or edit / remove the one it has. */
export function designState(
  design: Design,
): { kind: "none" } | { kind: "has"; id: string; note: string } {
  if (!design) return { kind: "none" };
  return {
    kind: "has",
    id: design.id,
    note: design.published
      ? "Turning the layer on changes how the map looks."
      : "Not published yet: it doesn't change the map until you publish it.",
  };
}

/** "3 pins and 1 hotspot". Trails are hidden for now, so they aren't counted. */
export function describeCounts(l: { pins: number; hotspots: number }) {
  const parts = (
    [
      [l.pins, "pin"],
      [l.hotspots, "hotspot"],
    ] as const
  )
    .filter(([n]) => n > 0)
    .map(([n, w]) => `${n} ${w}${n === 1 ? "" : "s"}`);
  if (parts.length <= 1) return parts[0] ?? "nothing";
  return `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

/** What deleting a layer does to its drops and its map design. */
export function deleteLayerText(l: { pins: number; hotspots: number; design: Design }) {
  const n = l.pins + l.hotspots;
  const gone = "Fans can't turn it on any more.";
  const drops = !n
    ? `It's empty. ${gone}`
    : n === 1
      ? `Its ${describeCounts(l)} stays on the map as a regular one. ${gone}`
      : `Its ${describeCounts(l)} stay on the map as regular ones. ${gone}`;
  return l.design ? `${drops} Its map design is deleted too.` : drops;
}

/**
 * The Layers panel's design button: its visible word, and a name that says which layer it is
 * for (every row has one, so "Design" alone can't be told apart by a screen reader or a bot).
 * `base`: the regular pins' row, whose design is the base look.
 */
export function designButtonText({
  name,
  design,
  base = false,
}: {
  name: string;
  design: { published: boolean } | null;
  base?: boolean;
}): { label: string; ariaLabel: string } {
  if (base)
    return design
      ? { label: design.published ? "Base look" : "Draft", ariaLabel: "Open the base look" }
      : {
          label: "Base look",
          ariaLabel: "Make the base look: how the map looks when no designed layer is on",
        };
  if (!design) return { label: "Design", ariaLabel: `Give ${name} its own map design` };
  return design.published
    ? { label: "Design", ariaLabel: `Open ${possessive(name)} map design` }
    : {
        label: "Draft",
        ariaLabel: `Open ${possessive(name)} map design (a draft: it doesn't change the map yet)`,
      };
}

/** "Food stalls'" / "Hospital's". */
const possessive = (name: string) => (name.endsWith("s") ? `${name}'` : `${name}'s`);

/** Who a published design reaches, for the publish dialog. */
export function publishScope(map: { layer: { name: string } | null; isBase: boolean }): string {
  if (map.layer)
    return `Anyone who turns on ${map.layer.name} sees it the next time they load the map.`;
  if (map.isBase)
    return "Everyone sees it when no designed layer is on, the next time they load the map.";
  return "Everyone who sees this map gets it the next time they load it.";
}
