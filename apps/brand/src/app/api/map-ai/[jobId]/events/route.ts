// Ask AI progress as server-sent events (the map editor; polling is the fallback).
export { GET } from "@wadzzo/api/brand/rest/map-ai-events";

// Next reads this literally from the route file, so it can't be re-exported. Each stream ends
// before this and the browser reconnects.
export const maxDuration = 60;
