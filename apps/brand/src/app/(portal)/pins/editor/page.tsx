import { redirect } from "next/navigation";

/**
 * Map designs now live in their layers (docs/layers, layer designs): there is no list of maps.
 * Old links land on the map, where each layer's design is opened from the Layers panel.
 */
export default function Page() {
  redirect("/pins");
}
