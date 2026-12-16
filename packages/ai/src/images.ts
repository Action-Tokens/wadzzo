import { GoogleGenAI } from "@google/genai";
import OpenAI, { toFile } from "openai";

import type { AiCall } from "./run";

export type ImageAspect = "square" | "landscape" | "portrait";

export type ImageRequest = {
  prompt: string;
  aspect?: ImageAspect;
  /** OpenAI quality; Gemini has none. */
  quality?: "low" | "medium" | "high";
  /** OpenAI output format (Gemini returns what it returns). */
  format?: "jpeg" | "png";
  /** Pictures to work from: an edit instead of a new image. */
  references?: { bytes: Buffer; mimeType: string }[];
};

export type ImageResult = { bytes: Buffer; mimeType: string };

const OPENAI_SIZE: Record<ImageAspect, "1024x1024" | "1536x1024" | "1024x1536"> = {
  square: "1024x1024",
  landscape: "1536x1024",
  portrait: "1024x1536",
};
const GEMINI_RATIO: Record<ImageAspect, string> = {
  square: "1:1",
  landscape: "3:2",
  portrait: "2:3",
};

const noImage = () => new Error("No image came back");

const QUALITY_RANK = { low: 0, medium: 1, high: 2 } as const;

/**
 * OpenAI image quality, capped by AI_IMAGE_QUALITY when it is set (e.g. "low" while testing, to
 * keep test images cheap). Unset in production: the caller's quality, else medium.
 */
function openAiQuality(wanted?: ImageRequest["quality"]): "low" | "medium" | "high" {
  const q = wanted ?? "medium";
  const cap = process.env.AI_IMAGE_QUALITY?.trim() as keyof typeof QUALITY_RANK | undefined;
  return cap && cap in QUALITY_RANK && QUALITY_RANK[cap] < QUALITY_RANK[q] ? cap : q;
}

/** Make (or, with references, edit) one image with the call's provider; logs its usage. */
export async function generateImage(ai: AiCall, req: ImageRequest): Promise<ImageResult> {
  const started = Date.now();
  const aspect = req.aspect ?? "square";
  if (ai.provider === "openai") {
    const client = new OpenAI({ apiKey: ai.apiKey });
    const format = req.format ?? "png";
    const res = req.references?.length
      ? await client.images.edit({
          model: ai.model,
          image: await Promise.all(
            req.references.map((r, i) =>
              toFile(r.bytes, `reference-${i}.${r.mimeType.split("/")[1] ?? "png"}`, {
                type: r.mimeType,
              }),
            ),
          ),
          prompt: req.prompt,
          size: OPENAI_SIZE[aspect],
          quality: openAiQuality(req.quality),
          n: 1,
        })
      : await client.images.generate({
          model: ai.model,
          prompt: req.prompt,
          size: OPENAI_SIZE[aspect],
          quality: openAiQuality(req.quality),
          output_format: format,
          ...(format === "jpeg" ? { output_compression: 85 } : {}),
          n: 1,
        });
    const u = res.usage as
      | {
          input_tokens?: number;
          output_tokens?: number;
          input_tokens_details?: { image_tokens?: number };
        }
      | undefined;
    await ai.log(
      {
        input: u?.input_tokens ?? 0,
        imageInput: u?.input_tokens_details?.image_tokens ?? 0,
        output: u?.output_tokens ?? 0,
        images: res.data?.length ?? 1,
      },
      { durationMs: Date.now() - started },
    );
    const b64 = res.data?.[0]?.b64_json;
    if (!b64) throw noImage();
    const mimeType = req.references?.length ? "image/png" : `image/${format}`;
    return { bytes: Buffer.from(b64, "base64"), mimeType };
  }

  const client = new GoogleGenAI({ apiKey: ai.apiKey });
  const res = await client.models.generateContent({
    model: ai.model,
    contents: [
      {
        role: "user",
        parts: [
          { text: req.prompt },
          ...(req.references ?? []).map((r) => ({
            inlineData: { mimeType: r.mimeType, data: r.bytes.toString("base64") },
          })),
        ],
      },
    ],
    config: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: GEMINI_RATIO[aspect] } },
  });
  await logGemini(ai, res.usageMetadata, started, 1);
  const part = res.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
  if (!part?.inlineData?.data) throw noImage();
  return {
    bytes: Buffer.from(part.inlineData.data, "base64"),
    mimeType: part.inlineData.mimeType ?? "image/png",
  };
}

type GeminiUsage = {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
  cachedContentTokenCount?: number;
};

/** Gemini bills thinking as output, but counts it apart from the answer. */
export function logGemini(ai: AiCall, u: GeminiUsage | undefined, started: number, images = 0) {
  return ai.log(
    {
      input: u?.promptTokenCount ?? 0,
      cachedInput: u?.cachedContentTokenCount ?? 0,
      output: (u?.candidatesTokenCount ?? 0) + (u?.thoughtsTokenCount ?? 0),
      reasoning: u?.thoughtsTokenCount ?? 0,
      images,
    },
    { durationMs: Date.now() - started },
  );
}
