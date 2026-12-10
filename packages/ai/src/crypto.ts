import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

import { AppError, ErrorCodes } from "@wadzzo/errors";

/**
 * Brands' provider keys are stored encrypted (AES-256-GCM) with AI_KEYS_ENCRYPTION_KEY: 32 bytes
 * as 64 hex characters or base64. The API and the worker need the same value. Kept separate from
 * ISSUER_ENCRYPTION_KEY so one leak doesn't expose the other.
 */
function key(): Buffer {
  const raw = process.env.AI_KEYS_ENCRYPTION_KEY?.trim();
  if (!raw)
    throw new AppError(ErrorCodes.CONFIG_MISSING, {
      message: "Saving AI keys isn't set up on this server (AI_KEYS_ENCRYPTION_KEY).",
    });
  const k = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, "hex") : Buffer.from(raw, "base64");
  if (k.length !== 32)
    throw new AppError(ErrorCodes.CONFIG_MISSING, {
      message: "AI_KEYS_ENCRYPTION_KEY must be 32 bytes (64 hex characters or base64).",
    });
  return k;
}

export const canStoreKeys = () => {
  try {
    key();
    return true;
  } catch {
    return false;
  }
};

/** "iv.tag.ciphertext", each base64. */
export function encryptSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), data].map((b) => b.toString("base64")).join(".");
}

export function decryptSecret(stored: string): string {
  const [iv, tag, data] = stored.split(".");
  if (!iv || !tag || !data)
    throw new AppError(ErrorCodes.INTERNAL, { message: "Stored AI key is malformed" });
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64"));
  decipher.setAuthTag(Buffer.from(tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString(
    "utf8",
  );
}
