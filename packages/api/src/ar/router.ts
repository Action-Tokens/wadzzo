import { fanBountyRouter } from "../shared/bounty";
import { brandsRouter } from "./routers/brands";
import { coinsRouter } from "./routers/coins";
import { marketRouter } from "../market/routers/market";
import { eventsRouter } from "./routers/events";
import { muralsRouter } from "./routers/murals";
import { onboardingRouter } from "../shared/onboarding";
import { claimRouter } from "./routers/claim";
import { mapsRouter } from "./routers/maps";
import { pinsRouter } from "./routers/pins";
import { trailsRouter } from "./routers/trails";
import { userRouter } from "./routers/user";
import { createTRPCRouter } from "../trpc";

export const appRouter = createTRPCRouter({
  pins: pinsRouter,
  maps: mapsRouter,
  trails: trailsRouter,
  claim: claimRouter,
  brands: brandsRouter,
  user: userRouter,
  onboarding: onboardingRouter,
  bounty: fanBountyRouter,
  events: eventsRouter,
  murals: muralsRouter,
  coins: coinsRouter,
  // The fan marketplace, read-only (every procedure is a public query): AR lists items and
  // sends people to the marketplace app to buy.
  market: marketRouter,
});

export type AppRouter = typeof appRouter;
