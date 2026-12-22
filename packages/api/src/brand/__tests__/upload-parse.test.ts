import fs from "fs";
import type { IncomingMessage } from "http";
import { PassThrough } from "stream";
import { describe, expect, it } from "vitest";

import { parseUpload, uploadedFile } from "../rest/multipart";

/** A browser's multipart POST with one file in the field "file", as the token-artwork upload sends it. */
function uploadRequest(name: string, body: string): IncomingMessage {
  const boundary = "----wadzzotest";
  const raw =
    `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\n` +
    `Content-Type: image/png\r\n\r\n${body}\r\n--${boundary}--\r\n`;
  const req = new PassThrough() as unknown as IncomingMessage;
  req.headers = {
    "content-type": `multipart/form-data; boundary=${boundary}`,
    "content-length": String(Buffer.byteLength(raw)),
  };
  setImmediate(() => (req as unknown as PassThrough).end(raw));
  return req;
}

describe("token artwork upload", () => {
  it("reads the uploaded file from the form", async () => {
    const files = await parseUpload(uploadRequest("fyron.png", "not really a png"));
    const file = uploadedFile(files);
    expect(file?.originalFilename).toBe("fyron.png");
    expect(fs.readFileSync(file!.filepath, "utf8")).toBe("not really a png");
    fs.unlinkSync(file!.filepath);
  });

  it("says when the form has no file", () => {
    expect(uploadedFile({})).toBeNull();
  });
});
