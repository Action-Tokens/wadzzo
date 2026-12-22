import formidable from "formidable";
import type { IncomingMessage } from "http";

/**
 * Reads a multipart upload. formidable 3 is used through its `formidable()` function: its ESM
 * build has no `formidable.IncomingForm`, which is what bundlers load.
 */
export function parseUpload(req: IncomingMessage) {
  return new Promise<formidable.Files>((resolve, reject) => {
    formidable().parse(req, (err, _fields, files) =>
      err ? reject(err instanceof Error ? err : new Error(String(err))) : resolve(files),
    );
  });
}

/** The file sent in the field "file". formidable 3 gives every field as a list. */
export function uploadedFile(files: formidable.Files): formidable.File | null {
  const field: formidable.File | formidable.File[] | undefined = files.file;
  return (Array.isArray(field) ? field[0] : field) ?? null;
}
