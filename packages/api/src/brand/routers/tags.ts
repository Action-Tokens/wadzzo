// server/api/routers/tag.ts
import { z } from "zod";
import { createTRPCRouter, creatorProcedure } from "../trpc";
import { webSearchText } from "@wadzzo/ai";
import { withAi } from "../server/ai/run-ai";

export const tagRouter = createTRPCRouter({
  // Get all tags created by the creator
  myTags: creatorProcedure
    .input(z.object({ creatorId: z.string().optional() }))
    .query(async ({ ctx, input }) => {
      const userId = input.creatorId ?? ctx.session.user.id;
      return await ctx.db.locationTag.findMany({
        where: { creatorId: userId },
        orderBy: { label: "asc" },
      });
    }),

  // Create a new tag
  create: creatorProcedure
    .input(z.object({ label: z.string().min(1), creatorId: z.string().optional() }))
    .mutation(async ({ ctx, input }) => {
      const userId = input.creatorId ?? ctx.session.user.id;
      const name = input.label.toLowerCase().replace(/\s+/g, "-");
      return await ctx.db.locationTag.upsert({
        where: { name },
        create: { name, label: input.label, creatorId: userId },
        update: {},
      });
    }),

  // Delete a tag
  delete: creatorProcedure
    .input(z.object({ id: z.string(), creatorId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const userId = input.creatorId ?? ctx.session.user.id;
      return await ctx.db.locationTag.delete({
        where: { id: input.id, creatorId: userId },
      });
    }),

  // AI generate tags based on title + description + type
  aiGenerate: creatorProcedure
    .input(
      z.object({
        title: z.string(),
        description: z.string().optional(),
        type: z.string(),
        latitude: z.number(),
        longitude: z.number(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      // check DB cache first
      const cached = await ctx.db.locationTagCache.findUnique({
        where: { title: input.title },
      });
      if (cached) {
        console.log(`Cache hit for "${input.title}"`);
        return { tags: cached.tags };
      }

      // reverse geocode
      let locationContext = "";
      try {
        const geoRes = await fetch(
          `https://nominatim.openstreetmap.org/reverse?lat=${input.latitude}&lon=${input.longitude}&format=json&addressdetails=1&zoom=16`,
          { headers: { "User-Agent": "YourAppName/1.0" } },
        );
        const geoData = (await geoRes.json()) as {
          address?: {
            neighbourhood?: string;
            suburb?: string;
            city?: string;
            town?: string;
            state?: string;
            country?: string;
            amenity?: string;
            leisure?: string;
            tourism?: string;
          };
        };
        const addr = geoData.address ?? {};
        locationContext = [
          addr.amenity,
          addr.leisure,
          addr.tourism,
          addr.neighbourhood ?? addr.suburb,
          addr.city ?? addr.town,
          addr.state,
          addr.country,
        ]
          .filter(Boolean)
          .join(", ");
      } catch {
        /* ignore */
      }

      // Web search with the brand's provider (OpenAI web search or Gemini Google Search).
      const textContent = await withAi(
        { userId: ctx.session.user.id },
        "text",
        "tags.generate",
        (ai) =>
          webSearchText(
            ai,
            `You are a location tagging expert for a map app.
Search the web to identify what this location pin really is.

Title: "${input.title}"
Coordinates: ${input.latitude}, ${input.longitude}
Address: ${locationContext || "unknown"}
Description: ${input.description?.trim() ?? "none"}
Type: ${input.type}

Generate exactly 7 search-optimized tags in this priority:
- ARTIST/CREATOR (thomas dambo, banksy)
- COLLECTION/SERIES (thomas dambo trolls)
- OBJECT TYPE (troll sculpture, fast food, coffee shop)
- THEME (outdoor art, family friendly, dining)
- LOCATION (city, state, country)

Return ONLY a valid JSON array of 7 strings.`,
          ),
      );

      let tags: string[] = [];
      try {
        const match = /\[[\s\S]*?\]/.exec(textContent);
        if (match) {
          tags = (JSON.parse(match[0]) as unknown[])
            .map((t) => String(t).toLowerCase().trim())
            .filter((t) => t.length > 0 && t.length < 50);
        }
      } catch {
        tags = textContent
          .replace(/```json|```/g, "")
          .split(/[\n,]+/)
          .map((t) =>
            t
              .replace(/^[-•*"'\[\]\s]+|["'\[\]\s]+$/g, "")
              .toLowerCase()
              .trim(),
          )
          .filter((t) => t.length > 0 && t.length < 50);
      }

      const result = [...new Set(tags)].slice(0, 7);

      // save to DB cache
      await ctx.db.locationTagCache.create({
        data: { title: input.title, tags: result },
      });

      return { tags: result };
    }),
});
