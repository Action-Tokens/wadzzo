// ReactVision's AR engine loads its files by address, so they are served from public/viro.
import { cpSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const app = join(dirname(fileURLToPath(import.meta.url)), "..");
const from = join(app, "node_modules/@reactvision/viro-web-renderer");
const to = join(app, "public/viro");
mkdirSync(to, { recursive: true });
for (const file of [
  "wasm/viro-web.js",
  "wasm/viro-web.wasm",
  "wasm/viro-web.data",
  "THIRD-PARTY-LICENSES.md",
])
  cpSync(join(from, file), join(to, file.split("/").pop()), { dereference: true });
