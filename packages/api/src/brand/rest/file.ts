import type formidable from "formidable";
import fs from "fs";
import type { NextApiRequest, NextApiResponse } from "next";

import { env } from "../../env";
import { getServerAuthSession } from "@wadzzo/auth";

import { pinataClient, type PinataResponse } from "../server/pinata";
import { parseUpload, uploadedFile } from "./multipart";

export const config = {
  api: {
    bodyParser: false,
  },
};

export type { PinataResponse };

async function saveFile(file: formidable.File): Promise<PinataResponse> {
  const stream = fs.createReadStream(file.filepath);
  const response = await (
    await pinataClient(env.PINATA_JWT)
  ).pinFileToIPFS(stream, {
    pinataMetadata: { name: file.originalFilename ?? "upload" },
  });
  fs.unlinkSync(file.filepath);
  return response;
}

/** POST: upload one file to IPFS (Pinata) and return its hash. GET: the latest pin. */
export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const session = await getServerAuthSession({ req, res });
  if (!session) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  if (req.method === "POST") {
    try {
      const file = uploadedFile(await parseUpload(req));
      if (!file) return res.status(400).send("No file");
      const { IpfsHash } = await saveFile(file);
      return res.send(IpfsHash);
    } catch (e) {
      console.error("[api/file] upload failed", e);
      return res.status(500).send("Upload Error");
    }
  }
  if (req.method === "GET") {
    try {
      const response = await (await pinataClient(env.PINATA_JWT)).pinList({ pageLimit: 1 });
      return res.json(response.rows[0]);
    } catch (e) {
      console.error("[api/file] list failed", e);
      return res.status(500).send("Server Error");
    }
  }
  return res.status(405).end();
}
