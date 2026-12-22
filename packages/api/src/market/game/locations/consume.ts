import type { NextApiRequest, NextApiResponse } from "next";
import { getToken } from "next-auth/jwt";
import { z } from "zod";
import { generateRedeemCode } from "@wadzzo/utils/redeem-code";
import { EnableCors } from "../cors";
import { hiddenByHunt } from "../../../ar/server/hunts";
import { huntSpotProblem } from "../../../brand/server/hunts";
import { platformBranding } from "@wadzzo/platform/branding";
import { db } from "@wadzzo/db/server";
import { getCurrentPlatform } from "@wadzzo/platform/server";
import { AppError, ErrorCodes } from "@wadzzo/errors";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  await EnableCors(req, res);
  const token = await getToken({ req });

  if (!token) {
    return res.status(401).json({ error: "User is not authenticated" });
  }

  const pubkey = token.sub;

  if (!pubkey) {
    return res.status(404).json({ error: "pubkey not found" });
  }

  const data = z.object({ location_id: z.string() }).safeParse(req.body);

  if (!data.success) {
    return res.status(400).json({ error: data.error });
  }

  const loc = data.data;

  const location = await db.location.findUnique({
    include: {
      _count: {
        select: {
          consumers: { where: { userId: pubkey } },
        },
      },
      locationGroup: true,
    },
    where: { id: loc.location_id },
  });

  if (!location?.locationGroup) {
    return res.status(422).json({ success: false, data: "Could not find the location" });
  }

  // This old game checks neither distance nor order, so it can't collect a hunt's spots
  // (docs/hunts), and never a pin that isn't on the map: a hunt's reward is one of those.
  if (
    location.hidden ||
    location.locationGroup.hidden ||
    (await huntSpotProblem(db, [location.locationGroup.id])) ||
    (await hiddenByHunt(db, location.locationGroup.id))
  ) {
    return res
      .status(422)
      .json({ success: false, data: `Collect this one in the ${platformBranding.name} app` });
  }

  // ── Helper: generate a unique redeem code with collision retry ──────────────
  const getUniqueRedeemCode = async (): Promise<string> => {
    for (let i = 0; i < 10; i++) {
      const code = generateRedeemCode();
      const exists = await db.locationConsumer.findUnique({
        where: { redeemCode: code },
      });
      if (!exists) return code;
    }
    // Extremely unlikely — 32^6 = ~1 billion combinations
    throw new AppError(ErrorCodes.INTERNAL, {
      message: "Could not generate a unique redeem code",
    });
  };

  if (location.locationGroup.multiPin) {
    if (location._count.consumers <= 0 && location.locationGroup.remaining > 0) {
      const redeemCode = await getUniqueRedeemCode();

      await db.locationConsumer.create({
        data: {
          locationId: location.id,
          userId: pubkey,
          claimedAt: new Date(),
          redeemCode,
          // the site the pin was claimed on (each platform keeps its own claims)
          platformId: (await getCurrentPlatform()).id,
        },
      });

      await db.locationGroup.update({
        where: { id: location.locationGroup.id },
        data: { remaining: { decrement: 1 } },
      });

      return res.status(200).json({ success: true, data: "Location consumed" });
    } else {
      return res.status(422).json({ success: false, data: "Location limit reached" });
    }
  } else {
    const hasConsumer = await db.locationGroup.findFirst({
      where: {
        locations: {
          some: {
            consumers: { some: { userId: pubkey } },
          },
        },
        id: location.locationGroup.id,
      },
    });

    if (!hasConsumer) {
      const redeemCode = await getUniqueRedeemCode();

      await db.locationConsumer.create({
        data: {
          locationId: location.id,
          userId: pubkey,
          claimedAt: new Date(),
          redeemCode,
          // the site the pin was claimed on (each platform keeps its own claims)
          platformId: (await getCurrentPlatform()).id,
        },
      });

      await db.locationGroup.update({
        where: { id: location.locationGroup.id },
        data: { remaining: { decrement: 1 } },
      });

      return res.status(200).json({ success: true, data: "Location consumed" });
    } else {
      return res.status(422).json({ success: false, data: "Location limit reached" });
    }
  }
}
