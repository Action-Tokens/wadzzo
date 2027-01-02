import { ViroTelemetry } from "@reactvision/react-viro";

/**
 * ReactVision, for everything in this app: import it from here, never from the package. By itself it
 * tells its makers about every AR screen that opens; fans didn't agree to that, so it is switched
 * off before any can.
 */
ViroTelemetry.setEnabled(false);

export * from "@reactvision/react-viro";

/** Where its engine's files are served from (`scripts/copy-viro.mjs`). */
export const VIRO_ASSETS = "/viro/";
