import { HumanMessage, SystemMessage } from "@wadzzo/ai";
import { Readable } from "stream";
import { z } from "zod";

import { env } from "../../env";
import { FILL_FORMS, FILL_SCHEMAS, FORM_BRIEF } from "@wadzzo/schemas/ai-forms";
import { chatModel, completeText, generateImage } from "@wadzzo/ai";
import { aiStatus, withAi } from "../server/ai/run-ai";
import { createTRPCRouter, creatorProcedure } from "../trpc";
import { uploadBufferToS3 } from "@wadzzo/storage";
import { pinataClient } from "../server/pinata";
import { ipfsHashToPinataGatewayUrl } from "@wadzzo/utils/ipfs";
import { platformBranding } from "@wadzzo/platform/branding";
import { AppError, ErrorCodes } from "@wadzzo/errors";

const formEnum = z.enum(FILL_FORMS);
const context = z.record(z.string(), z.string().max(4000)).default({});

const RULES = `Rules:
- Write in the same language the brand writes in.
- Be specific and vivid, never generic filler; no hashtags or emoji unless the brand used them.
- Never invent URLs, prices, addresses or facts the brand didn't give; use null when unknown.
- Respect every detail the brand gave (dates, numbers, names).`;

async function brandLine(db: import("@wadzzo/db").Db, userId: string) {
  const c = await db.creator.findUnique({
    where: { id: userId },
    select: { name: true, bio: true },
  });
  return c ? `The brand is "${c.name}"${c.bio ? ` — ${c.bio.slice(0, 300)}` : ""}.` : "";
}

const contextBlock = (ctx: Record<string, string>) => {
  const lines = Object.entries(ctx)
    .filter(([, v]) => v.trim())
    .map(([k, v]) => `- ${k}: ${v.slice(0, 1500)}`);
  return lines.length
    ? `What's already in the form:\n${lines.join("\n")}`
    : "The form is empty so far.";
};

export const aiRouter = createTRPCRouter({
  /** Free AI uses left today, and which kinds of work run on the brand's own key. */
  usage: creatorProcedure.query(({ ctx }) => aiStatus(ctx.session.user.id)),

  /** "Fill with AI": one description → every field of a form, for the brand to review. */
  fillForm: creatorProcedure
    .input(
      z.object({
        form: formEnum,
        prompt: z.string().trim().min(3, "Describe what you want to create").max(2000),
        now: z.string().describe("Brand's local date-time"),
        timeZone: z.string().max(64),
        context,
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const schema = FILL_SCHEMAS[input.form];
      const brand = await brandLine(ctx.db, ctx.session.user.id);
      return withAi({ userId: ctx.session.user.id }, "text", "ai.fill", async (ai) => {
        const out = await chatModel(ai)
          .withStructuredOutput(schema, { name: "form", strict: true })
          .invoke([
            new SystemMessage(`You fill in the form for ${FORM_BRIEF[input.form]} on ${platformBranding.name}, a brand portal. ${brand}
It is now ${input.now} (${input.timeZone}). Choose sensible defaults for anything the brand didn't specify, and dates in the future.
${RULES}`),
            new HumanMessage(`${contextBlock(input.context)}\n\nWhat the brand wants:\n${input.prompt}`),
          ]);
        if (!out)
          throw new AppError(ErrorCodes.AI_GENERATION_FAILED, {
            message: "The AI didn't return a form. Try rephrasing.",
          });
        return out;
      });
    }),

  /** Write or rework one field, using the rest of the form as context. */
  writeField: creatorProcedure
    .input(
      z.object({
        form: formEnum,
        field: z.string().max(60),
        mode: z.enum(["write", "improve", "shorter", "longer", "fun", "professional"]),
        current: z.string().max(8000).default(""),
        format: z.enum(["text", "html"]).default("text"),
        maxChars: z.number().int().min(10).max(5000).optional(),
        context,
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const task = {
        write: `Write the ${input.field}.`,
        improve: `Improve this ${input.field}: clearer, tighter, better flow. Keep its meaning and facts.`,
        shorter: `Make this ${input.field} noticeably shorter. Keep the key facts.`,
        longer: `Expand this ${input.field} with more useful, specific detail (no invented facts).`,
        fun: `Rewrite this ${input.field} to be more playful and exciting.`,
        professional: `Rewrite this ${input.field} to sound polished and professional.`,
      }[input.mode];
      const format =
        input.format === "html"
          ? "Return simple HTML only (<p>, <strong>, <em>, <ul><li>, <br>), no markdown, no code fences."
          : "Return plain text only, no quotes, no markdown.";
      const brand = await brandLine(ctx.db, ctx.session.user.id);
      return withAi({ userId: ctx.session.user.id }, "text", "ai.text", async (ai) => {
        const raw = await completeText(
          ai,
          `You write copy for ${FORM_BRIEF[input.form]} on ${platformBranding.name}. ${brand}
${RULES}
${format}${input.maxChars ? ` Stay under ${input.maxChars} characters.` : ""} Return only the ${input.field} itself.`,
          `${contextBlock(input.context)}\n\n${task}${input.current.trim() ? `\n\nCurrent ${input.field}:\n${input.current}` : ""}`,
        );
        let text = raw.replace(/^```(?:html)?\s*|\s*```$/g, "");
        if (input.format === "text") text = text.replace(/^["“](.*)["”]$/s, "$1");
        if (input.maxChars) text = text.slice(0, input.maxChars);
        if (!text)
          throw new AppError(ErrorCodes.AI_GENERATION_FAILED, {
            message: "The AI came back empty. Try again.",
          });
        return { text };
      });
    }),

  /** Generate an image and store it (S3, or IPFS for asset thumbnails). */
  generateImage: creatorProcedure
    .input(
      z.object({
        form: formEnum,
        prompt: z.string().trim().min(3, "Describe the image").max(1500),
        aspect: z.enum(["square", "wide", "portrait"]).default("wide"),
        destination: z.enum(["s3", "ipfs"]).default("s3"),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const aspect = ({ square: "square", wide: "landscape", portrait: "portrait" } as const)[
        input.aspect
      ];
      // Pin and hotspot covers are shown small (a map thumbnail, a sheet cover), so the much
      // faster "low" quality is enough; everything else keeps "medium".
      const quality = input.form === "pin" || input.form === "hotspot" ? "low" : "medium";
      return withAi({ userId: ctx.session.user.id }, "image", "ai.image", async (ai) => {
        // JPEG instead of PNG (OpenAI): a fraction of the bytes to send back, upload and load.
        const { bytes, mimeType } = await generateImage(ai, {
          prompt: `${input.prompt}\n\nFor ${FORM_BRIEF[input.form]}. High quality, eye-catching, no words, letters, logos or watermarks.`,
          aspect,
          quality,
          format: "jpeg",
        }).catch((e: unknown) => {
          if (e instanceof Error && e.message === "No image came back")
            throw new AppError(ErrorCodes.AI_GENERATION_FAILED, {
              message: "No image came back. Try again.",
            });
          throw e;
        });

        const file = `ai-thumbnail.${mimeType === "image/png" ? "png" : "jpg"}`;
        if (input.destination === "ipfs") {
          const stream = Object.assign(Readable.from(bytes), { path: file });
          const pinned = await (
            await pinataClient(env.PINATA_JWT)
          ).pinFileToIPFS(stream, {
            pinataMetadata: { name: file },
          });
          return {
            url: ipfsHashToPinataGatewayUrl(pinned.IpfsHash),
            ipfsHash: pinned.IpfsHash,
          };
        }
        return {
          url: await uploadBufferToS3(bytes, mimeType),
          ipfsHash: null,
        };
      });
    }),
});
