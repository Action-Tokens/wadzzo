import { createTRPCRouter } from "../../trpc";
import { appReleasesRouter } from "./appReleases";
import { auditRouter } from "./audit";
import { creatorRouter } from "./creator";
import { eventFinderRouter } from "./event-finder";
import { muralsAdminRouter } from "./murals";
import { platformsRouter } from "./platforms";
import { userRouter } from "./users";

/**
 * This is the primary router for your server.
 *
 * All routers added in /api/routers should be manually added here.
 */
export const adminRouter = createTRPCRouter({
  creator: creatorRouter,
  user: userRouter,
  murals: muralsAdminRouter,
  platforms: platformsRouter,
  audit: auditRouter,
  appReleases: appReleasesRouter,
  eventFinder: eventFinderRouter,
});

// export type definition of API
