"use client";

import { HolidayEffects } from "@wadzzo/ui/components/holiday-effects";
import { usePathname } from "next/navigation";

/** Nothing is drawn over the camera: the AR view, and `/play`, the phone app's games over its own. */
const CAMERA_PAGES = ["/ar", "/play"];

/** The seasonal decoration, on every page but the camera ones. */
export function SiteHolidayEffects() {
  return CAMERA_PAGES.includes(usePathname()) ? null : <HolidayEffects />;
}
