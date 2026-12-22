import { createTRPCRouter } from "../../trpc";
import { customMapRouter } from "./custom-map";
import { layerRouter } from "./layer";
import { pinRouter } from "./pin";
import { reportRouter } from "./report";
import { shapeRouter } from "./shape";
import { templateRouter } from "./template";
import { huntRouter } from "./hunt";
import { trxRouter } from "./transactions";

/**
 * This is the primary router for your server.
 *
 * All routers added in /api/routers should be manually added here.
 */
export const mapsRouter = createTRPCRouter({
  custom: customMapRouter,
  layer: layerRouter,
  pin: pinRouter,
  report: reportRouter,
  shape: shapeRouter,
  template: templateRouter,
  hunt: huntRouter,
  trx: trxRouter,
});

// export type definition of API
