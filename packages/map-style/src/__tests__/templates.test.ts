import { describe, expect, it } from "vitest";

import { TEMPLATE_IDS, THEMES } from "../doc";
import {
  CLASSIC_TEMPLATES,
  GALLERY_TEMPLATES,
  localTemplateStyle,
  MAP_TEMPLATES,
  templateById,
} from "../templates";
import { validateStyle } from "../validate";

describe("new map starting points", () => {
  it("has a template for every id and every tile", () => {
    expect(MAP_TEMPLATES.map((t) => t.id).sort()).toEqual(
      TEMPLATE_IDS.filter((id) => id !== "imported").sort(),
    );
    for (const tile of [...GALLERY_TEMPLATES, ...CLASSIC_TEMPLATES])
      expect(templateById(tile.id)).toBeDefined();
  });

  it("makes Standard variants as a basemap import with their settings, per theme", () => {
    const faded = templateById("faded")!;
    expect(localTemplateStyle(faded, "light")!.imports).toEqual([
      {
        id: "basemap",
        url: "mapbox://styles/mapbox/standard",
        config: { theme: "faded", lightPreset: "day" },
      },
    ]);
    expect(localTemplateStyle(faded, "dark")!.imports![0]).toMatchObject({
      config: { theme: "faded", lightPreset: "night" },
    });
  });

  it("writes styles that pass the style spec", () => {
    for (const t of MAP_TEMPLATES)
      for (const theme of THEMES) {
        const style = localTemplateStyle(t, theme);
        if (style) expect(validateStyle(style), `${t.id} ${theme}`).toEqual([]);
      }
  });

  it("leaves downloaded styles to Mapbox", () => {
    expect(localTemplateStyle(templateById("streets")!, "light")).toBeNull();
    expect(localTemplateStyle(templateById("wadzzo-3d")!, "light")).toBeNull();
  });
});
