import { createTRPCRouter, creatorProcedure } from "../trpc";
import { z } from "zod";
import { completeText } from "@wadzzo/ai";
import { withAi } from "../server/ai/run-ai";
import { AppError, ErrorCodes } from "@wadzzo/errors";
import { isKnownError } from "@wadzzo/errors/trpc";

const enhanceDescriptionSchema = z.object({
  description: z.string().min(1, "Description cannot be empty"),
});

/**
 * "Enhance" button on description fields. (The old pin-analysis chat that used
 * to live here was replaced by the map agent — see routers/agent.ts.)
 */
export const pinAgentRouter = createTRPCRouter({
  enhanceDescription: creatorProcedure
    .input(enhanceDescriptionSchema)
    .mutation(async ({ ctx, input }) => {
      try {
        const enhancedDescription = await withAi(
          { userId: ctx.session.user.id },
          "text",
          "ai.enhance",
          (ai) =>
            completeText(
              ai,
              `You are an expert copywriter specializing in creating engaging and compelling descriptions . 
Your task is to enhance user-provided descriptions within 50-100 words by:
- Rewrite the user's description to be clearer, more professional, and well-structured.
- Keep the original meaning.
- Do NOT add new information.
- Fix grammar, spelling, and sentence flow.
- Make it concise and easy to understand.

Return ONLY the enhanced description, nothing else.`,
              `Please enhance this description:\n\n"${input.description}"`,
              { maxTokens: 300 },
            ),
        );

        if (!enhancedDescription) {
          throw new AppError(ErrorCodes.AI_GENERATION_FAILED, { message: "No response from AI" });
        }

        return {
          enhancedDescription: enhancedDescription.trim(),
        };
      } catch (error) {
        if (isKnownError(error)) throw error;
        console.error("Description enhancement error:", error);
        throw new AppError(ErrorCodes.AI_GENERATION_FAILED, {
          message: "Failed to enhance description",
        });
      }
    }),
});
