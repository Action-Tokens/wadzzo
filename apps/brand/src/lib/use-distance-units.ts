"use client";

import { useSyncExternalStore } from "react";

import { defaultUnits, units, type DistanceUnits } from "@wadzzo/platform/units";

/** The choice only changes on this page through a reload, so there is nothing to listen to. */
const noop = () => () => undefined;

/**
 * The person's distance units (`@wadzzo/platform/units`), safe to render: the server can't see the
 * choice, so the first render uses the platform default and the browser switches right after.
 */
export const useDistanceUnits = (): DistanceUnits =>
  useSyncExternalStore(noop, units, defaultUnits);
