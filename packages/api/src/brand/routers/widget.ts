/* eslint-disable  */
import { ItemPrivacy } from "@wadzzo/db";
import { completeText } from "@wadzzo/ai";
import { z } from "zod";
import { env } from "../../env";
import { WADZZO_AR_URL } from "@wadzzo/schemas/embed";
import { createTRPCRouter, publicProcedure, protectedProcedure } from "../trpc";
import { platformScope } from "@wadzzo/platform/server";
import { Location } from "@wadzzo/schemas/game-location";
import { findNearestLocation } from "@wadzzo/geo/distance";
import { AppError, ErrorCodes, isAppError } from "@wadzzo/errors";
import { platformBranding } from "@wadzzo/platform/branding";
import { formatDistance } from "@wadzzo/platform/units";
import { onPublicMaps } from "../../ar/server/hunts";
import { withAi, withPlatformAi } from "../server/ai/run-ai";

export const widgetRouter = createTRPCRouter({
  generateDescriptions: protectedProcedure
    .input(
      z.object({
        pinId: z.string(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      // First, find the location to get its coordinates
      const location = await ctx.db.location.findUnique({
        where: {
          id: input.pinId,
        },
      });

      if (!location) {
        throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, {
          message: "Location not found",
        });
      }

      // Check if user is authorized to generate descriptions for this pin
      const locationGroup = await ctx.db.locationGroup.findFirst({
        where: {
          locations: {
            some: {
              id: input.pinId,
            },
          },
          creatorId: ctx.session.user.id,
        },
      });

      if (!locationGroup) {
        throw new AppError(ErrorCodes.AUTH_FORBIDDEN, {
          message: "You are not authorized to generate descriptions for this location",
        });
      }

      // Get the URL from the location group or create a Google Maps URL if not available
      const locationUrl = locationGroup.link;

      if (!locationUrl) {
        throw new AppError(ErrorCodes.RESOURCE_NOT_FOUND, {
          message: "Location URL not found",
        });
      }

      try {
        const content = await withAi(
          { userId: ctx.session.user.id },
          "text",
          "widget.describe",
          (ai) =>
            completeText(
              ai,
              `You are a creative assistant specializing in location-based marketing. 
                        Your task is to:
                        1. Crawl and analyze the content from this URL: ${locationUrl}
                        2. Create a comprehensive 2-3 line summary of what you find at this location (business, attraction, etc.)
                        3. Based on this summary, generate 5 engaging and varied descriptions (under 100 characters each)
                        
                        Each description should highlight different aspects such as:
                        - The atmosphere and vibe of the place
                        - Notable landmarks or surroundings
                        - Unique selling points or features
                        - Customer experience or benefits
                        - Special offerings or promotions
                        
                        Format your response as a JSON object with:
                        - A "summary" field containing your 2-3 line detailed summary
                        - A "descriptions" array with your 5 short marketing-friendly descriptions
                        
                        Example: { 
                          "summary": "A detailed 2-3 line summary about the location based on the URL content...",
                          "descriptions": ["Description 1", "Description 2", "Description 3", "Description 4", "Description 5"] 
                        }`,
              "Reply with the JSON object only.",
            ),
        );
        const json = /\{[\s\S]*\}/.exec(content)?.[0];
        const parsedContent = json ? JSON.parse(json) : { summary: "", descriptions: [] };

        // Store the AI-generated descriptions and summary in the database
        if (parsedContent.descriptions && parsedContent.descriptions.length > 0) {
          await ctx.db.locationGroup.update({
            where: { id: locationGroup.id },
            data: {
              aiUrlDescriptions: parsedContent.descriptions,
              description: parsedContent.summary || locationGroup.description, // Update description with summary if available
            },
          });
        }

        return {
          success: true,
          descriptions: parsedContent.descriptions || [],
          summary: parsedContent.summary || "",
        };
      } catch (error) {
        // The free-allowance limit (and its "add a key" message) reaches the person as is.
        if (isAppError(error) && error.code === ErrorCodes.AI_LIMIT_REACHED) throw error;
        console.error("Error generating descriptions:", error);
        throw new AppError(ErrorCodes.EXTERNAL_SERVICE_FAILED, {
          message: "Failed to generate descriptions",
        });
      }
    }),

  getPublicLocations: publicProcedure
    .input(
      z
        .object({
          creatorIds: z.array(z.string()).optional(),
        })
        .optional(),
    )
    .query(async ({ ctx, input }) => {
      // Base query conditions
      const baseConditions = {
        approved: { equals: true },
        endDate: { gte: new Date() },
        subscriptionId: { equals: null },
        remaining: { gt: 0 },
        ...onPublicMaps(),
      };

      // Add creator filter if creatorIds are provided
      const whereCondition = {
        ...baseConditions,
        ...platformScope(ctx),
        ...(input?.creatorIds && input.creatorIds.length > 0
          ? {
              privacy: {
                in: [ItemPrivacy.PUBLIC, ItemPrivacy.PRIVATE, ItemPrivacy.TIER],
              },
              creatorId: { in: input.creatorIds },
            }
          : { privacy: { in: [ItemPrivacy.PUBLIC] } }),
      };

      const locationGroup = await ctx.db.locationGroup.findMany({
        where: whereCondition,
        include: {
          locations: { where: { hidden: false } },
          creator: {
            include: {
              pageAsset: {
                select: {
                  code: true,
                  issuer: true,
                },
              },
            },
          },
        },
      });

      const pins = locationGroup
        .flatMap((group) => {
          const multiPin = group.multiPin;

          if (multiPin) {
            return group.locations.map((location) => ({
              ...location,
              ...group,
              id: location.id,
              collected: false,
            }));
          } else {
            return group.locations.map((location) => ({
              ...location,
              ...group,
              id: location.id,
              collected: false,
            }));
          }
        })
        .filter((location) => location !== undefined);

      const WadzzoIconURL = `${(env.NEXT_PUBLIC_URL ?? platformBranding.urls.brandPortal).replace(/\/$/, "")}${platformBranding.assets.mark}`;
      // pin image, then the brand's, then the platform's (empty values count as missing)
      const firstImage = (...c: (string | null | undefined)[]) => c.find((s) => s?.trim()) ?? WadzzoIconURL;
      const locations: Location[] = pins.map((location) => {
        return {
          id: location.id,
          lat: location.latitude,
          lng: location.longitude,
          title: location.title,
          description: location.description ?? "No description provided",
          brand_name: location.creator.name,
          url: location.link ?? WADZZO_AR_URL,
          image_url: firstImage(location.image, location.creator.profileUrl),
          collected: false,
          collection_limit_remaining: location.remaining,
          auto_collect: location.autoCollect,
          brand_image_url: firstImage(location.creator.profileUrl),
          circular_image_url:
            firstImage(location.creator.circularProfileUrl, location.creator.profileUrl),
          // Embed pins are never collected from the widget.
          redeemCode: null,
          isRedeemed: null,
          brand_id: location.creatorId,
          public: true,
          aiUrlDescriptions: location.aiUrlDescriptions,
        };
      });

      return { locations };
    }),

  answerQuestion: publicProcedure
    .input(
      z.object({
        question: z.string(),
        userLocation: z
          .object({
            latitude: z.number(),
            longitude: z.number(),
          })
          .optional()
          .nullable(),
        creatorIds: z.array(z.string()).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      // Fetch all creators and locations to build context for OpenAI
      const locationGroups = await ctx.db.locationGroup.findMany({
        where: {
          ...platformScope(ctx),
          approved: { equals: true },
          endDate: { gte: new Date() },
          ...(input.creatorIds && input.creatorIds.length > 0
            ? {
                privacy: {
                  in: [ItemPrivacy.PUBLIC, ItemPrivacy.PRIVATE, ItemPrivacy.TIER],
                },
                creatorId: { in: input.creatorIds },
              }
            : { privacy: { in: [ItemPrivacy.PUBLIC] } }),
          remaining: { gt: 0 },
          ...onPublicMaps(),
        },
        include: {
          locations: { where: { hidden: false } },
          creator: {
            include: {
              pageAsset: {
                select: {
                  code: true,
                  issuer: true,
                },
              },
            },
          },
        },
      });

      // Find nearest location if user location is provided
      let nearestLocation = null;
      if (input.userLocation?.latitude && input.userLocation?.longitude) {
        const allLocations = locationGroups.flatMap((group) =>
          group.locations.map((loc) => ({
            ...loc,
            groupTitle: group.title,
            groupDescription: group.description,
            brandName: group.creator.name,
            brandId: group.creatorId,
          })),
        );

        nearestLocation = findNearestLocation(
          input.userLocation.latitude,
          input.userLocation.longitude,
          allLocations,
        );
      }

      // Format the data to create a context for OpenAI
      const context = locationGroups.map((group) => {
        const locations = group.locations.map((loc) => ({
          id: loc.id,
          latitude: loc.latitude,
          longitude: loc.longitude,
        }));

        return {
          brand: {
            id: group.creatorId,
            name: group.creator.name,
            profileUrl: group.creator.profileUrl,
          },
          locations,
          title: group.title,
          description: group.description,
          remaining: group.remaining,
        };
      });

      // Create a system prompt with the context
      const systemPrompt = `
You are {platformBranding.name}'s assistant for a location-based deal discovery platform. 
You have access to information about brands/creators and their locations.

${
  input.creatorIds && input.creatorIds.length > 0
    ? `You're specifically providing information about ${locationGroups.length} creators that the user has selected to view on the map.`
    : "You have information about all public brand locations currently available."
}

Here's the information about available brands and their locations:

${JSON.stringify(context, null, 2)}

${
  input.userLocation?.latitude && input.userLocation?.longitude
    ? `The user's current location is: Latitude ${input.userLocation.latitude}, Longitude ${input.userLocation.longitude}`
    : "Note: The user has not shared their current location."
}

${
  nearestLocation
    ? `Based on the user's location, the nearest location is "${nearestLocation.location.groupTitle}" by ${nearestLocation.location.brandName}, which is approximately ${formatDistance(nearestLocation.distance * 1000, { style: "fine" })} away.`
    : ""
}

Use this information to answer the user's questions about brands, locations, and deals.
If asked about the nearest location or distance, use the provided nearest location information if available.
If you don't have enough information to answer a specific question, be honest and suggest they contact the brand directly.
Keep your answers helpful, friendly, and concise.
`;

      try {
        const answer = await withPlatformAi("text", "widget.chat", (ai) =>
          completeText(ai, systemPrompt, input.question, { maxTokens: 500 }),
        );

        return {
          answer: answer || "Sorry, I couldn't generate a response.",
        };
      } catch (error) {
        console.error("OpenAI API error:", error);
        return {
          answer:
            "Sorry, I'm having trouble connecting to my brain right now. Please try again later.",
        };
      }
    }),
});
