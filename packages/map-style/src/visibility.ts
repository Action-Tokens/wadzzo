/** Style endpoint path for a published map (both apps serve it from their own origin). */
export const mapStylePath = (id: string, theme: "light" | "dark", version: number) =>
  `/api/maps/${encodeURIComponent(id)}/style/${theme}?v=${version}`;
