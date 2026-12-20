import { seasonalThemesResponse } from "@wadzzo/api/shared/seasonal-themes";
import { db } from "@wadzzo/db/server";

/**
 * GET /api/seasonal-themes: the Christmas and New Year decorations a super admin switched on for
 * this platform, with their dates (Admin › Platforms). Public; the page decides on the visitor's
 * own day.
 */
export const dynamic = "force-dynamic";

export function GET() {
  return seasonalThemesResponse(db);
}
