// AI pin silhouettes for Pin Studio: a description, and optionally a reference image or link,
// in; one black silhouette image out. The browser traces it into an editable outline, so the
// image itself is never stored.

import { AppError, ErrorCodes } from "@wadzzo/errors";
import { fetchPublicFile, renderOutlinePng } from "@wadzzo/storage";

import { generateImage, type AiCall } from "@wadzzo/ai";

/** Images the model takes as a reference. */
const REFERENCE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
type RefType = (typeof REFERENCE_TYPES)[number];
const MAX_REFERENCE_BYTES = 8 * 1024 * 1024;

const refuse = (message: string) => new AppError(ErrorCodes.VALIDATION_FAILED, { message });

const asRefType = (contentType: string): RefType | null => {
  const t = contentType.split(";")[0]!.trim().toLowerCase();
  return (REFERENCE_TYPES as readonly string[]).includes(t) ? (t as RefType) : null;
};

/** `data:image/png;base64,…` from the browser → bytes and type. */
export function decodeDataUrl(dataUrl: string): { bytes: Buffer; type: RefType } {
  const m = /^data:([a-z/+.-]+);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  const type = m ? asRefType(m[1]!) : null;
  if (!m || !type) throw refuse("The reference image must be a PNG, JPG or WebP");
  const bytes = Buffer.from(m[2]!, "base64");
  if (bytes.length > MAX_REFERENCE_BYTES) throw refuse("The reference image is over 8 MB");
  return { bytes, type };
}

/** The preview image a web page declares (Open Graph / Twitter card), resolved against the page. */
export function pagePreviewImage(html: string, pageUrl: string): string | null {
  const tags = html.match(/<meta\b[^>]*>/gi) ?? [];
  for (const key of ["og:image:secure_url", "og:image", "twitter:image", "twitter:image:src"]) {
    for (const tag of tags) {
      const name = /(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]?.toLowerCase();
      const content = /content\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1];
      if (name === key && content) {
        try {
          return new URL(content.replace(/&amp;/g, "&"), pageUrl).toString();
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

/**
 * A reference link → image bytes. An image link is used as it is; a web page
 * is used through its preview image. Fetched only through the public-URL guard
 * (no private addresses, size-capped, redirects checked).
 */
export async function fetchReference(url: string): Promise<{ bytes: Buffer; type: RefType }> {
  let file: { bytes: Buffer; contentType: string };
  try {
    file = await fetchPublicFile(url, { maxBytes: MAX_REFERENCE_BYTES });
  } catch (e) {
    if (e instanceof AppError) throw e;
    throw refuse("That link couldn't be opened");
  }
  const direct = asRefType(file.contentType);
  if (direct) return { bytes: file.bytes, type: direct };
  if (file.contentType.toLowerCase().includes("text/html")) {
    const preview = pagePreviewImage(file.bytes.toString("utf8"), url);
    if (preview) {
      const img = await fetchPublicFile(preview, { maxBytes: MAX_REFERENCE_BYTES }).catch(
        () => null,
      );
      const type = img ? asRefType(img.contentType) : null;
      if (img && type) return { bytes: img.bytes, type };
    }
    throw refuse("That page has no preview image to use — link to an image instead");
  }
  throw refuse("That link isn't an image (PNG, JPG or WebP) or a web page");
}

/** What the model is asked for: one filled shape a pin can use, never a copy of someone's work. */
export function silhouettePrompt(description: string, hasReference: boolean) {
  return [
    `A pin icon silhouette: ${description.trim()}.`,
    hasReference
      ? "Base the silhouette on the overall shape of the reference image."
      : "An original design, not a copy of any existing character, mascot, logo or artwork.",
    "Draw it as ONE solid black filled shape on a plain white background, centred and filling most of the square.",
    "One connected outline. No holes, no inner lines or details, no text, no shadows, no gradients, no border.",
  ].join(" ");
}

/**
 * What the model is asked when it redraws a brand's own outline (Pin Studio's
 * "Enhance with AI"): the same subject, cleaned up, evened out and polished,
 * plus the brand's own instruction if it gave one.
 */
export function enhancePrompt(instruction?: string) {
  const extra = instruction?.trim();
  return [
    "The image is a rough pin icon silhouette someone drew by hand.",
    "Redraw it as a clean, polished, professional icon silhouette of the same subject:",
    "keep its pose and overall proportions, smooth out wobbly or uneven edges and curves,",
    "and make the left and right sides match wherever the drawing looks meant to be symmetrical.",
    extra ? `Also: ${extra}.` : "",
    "Draw it as ONE solid black filled shape on a plain white background, centred and filling most of the square.",
    "One connected outline. No holes, no inner lines or details, no text, no shadows, no gradients, no border.",
  ]
    .filter(Boolean)
    .join(" ");
}

/** One image from the call's provider (an edit when there are references), as a PNG data URL. */
async function drawImage(
  ai: AiCall,
  prompt: string,
  references: { bytes: Buffer; type: RefType }[],
): Promise<string> {
  const { bytes, mimeType } = await generateImage(ai, {
    prompt,
    aspect: "square",
    quality: "low",
    format: "png",
    references: references.map((r) => ({ bytes: r.bytes, mimeType: r.type })),
  }).catch((e: unknown) => {
    if (e instanceof Error && e.message === "No image came back")
      throw new AppError(ErrorCodes.AI_GENERATION_FAILED, {
        message: "No image came back. Try again.",
      });
    throw e;
  });
  return `data:${mimeType};base64,${bytes.toString("base64")}`;
}

/** A brand's outline (a validated path), redrawn by the AI; returns an image data URL. */
export async function enhanceSilhouette(
  ai: AiCall,
  path: string,
  instruction?: string,
): Promise<string> {
  const drawing = await renderOutlinePng(path);
  return drawImage(ai, enhancePrompt(instruction), [{ bytes: drawing, type: "image/png" }]);
}

/** One silhouette image (data URL) for the description and references. */
export async function generateSilhouette(
  ai: AiCall,
  description: string,
  references: { bytes: Buffer; type: RefType }[],
): Promise<string> {
  // Provider errors are left to withAi, which turns them into friendly messages.
  return drawImage(ai, silhouettePrompt(description, references.length > 0), references);
}
