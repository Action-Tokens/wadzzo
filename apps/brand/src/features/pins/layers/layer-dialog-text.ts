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
  const drops =
    l.pins + l.hotspots
      ? `Its ${describeCounts(l)} stay on the map as regular ones. Fans lose the chip.`
      : "It's empty. Fans lose the chip.";
  return l.design ? `${drops} Its map design is deleted too.` : drops;
}
