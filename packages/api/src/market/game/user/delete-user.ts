import type { NextApiRequest, NextApiResponse } from "next";
import { getToken } from "next-auth/jwt";

import { deleteFirebaseUserByEmail } from "@wadzzo/wallet/server";

import { EnableCors } from "../cors";
import { db } from "@wadzzo/db/server";
import { AppError, ErrorCodes } from "@wadzzo/errors";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  await EnableCors(req, res);
  const token = await getToken({ req });

  if (!token?.sub) {
    return res.status(401).json({
      error: "User is not authenticated",
    });
  }
  if (token.email) {
    await deleteFirebaseUserByEmail(token.email);
  }
  try {
    const user = await db.user.findUnique({
      where: {
        id: token.sub,
      },
    });

    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }
    await db.user.delete({
      where: {
        id: token.sub,
      },
      include: {
        sessions: true,
        accounts: true,
        actorNotificationObjects: true,
        Admin: true,
        assets: true,
        Bounty: true,
        BountyComment: true,
        BountyDoubt: true,
        BountyDoubtMessage: true,
        BountyParticipant: true,
        BountySubmission: true,
        BountyWinner: true,
        comments: true,
        likes: true,
        followings: true,
        LocationConsumer: true,
        RedeemConsumer: true,
        songs: true,
        creator: true,
      },
    });

    res.status(200).json({ message: "User data is deleted successfully!" });
  } catch (error) {
    res.status(500).json({ message: "Error deleting data or sending email" });
  }
}
