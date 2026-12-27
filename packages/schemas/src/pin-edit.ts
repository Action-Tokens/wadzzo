import { PinType as PinTypeEnum } from "@wadzzo/db";
import { z } from "zod";

import { BADWORDS } from "./banned-word";
import { collectGameInput } from "./collect-game";
import { layerIdInput } from "./layer";
import { pinLookInputSchema } from "./pin-look";

/** Editing a pin: shared by the edit page and the API. */
export const updateMapFormSchema = z.object({
  pinId: z.string(),
  lat: z
    .number({
      message: "Latitude is required",
    })
    .min(-90)
    .max(90),
  lng: z
    .number({
      message: "Longitude is required",
    })
    .min(-180)
    .max(180),
  description: z.string().optional(), // Made optional
  title: z
    .string()
    .min(3, "Title must be at least 3 characters long")
    .refine(
      (value) => {
        return !BADWORDS.some((word) => value.toLowerCase().includes(word.toLowerCase()));
      },
      {
        message: "Input contains banned words.",
      },
    ),
  image: z.string().optional(),
  startDate: z.date().optional(),
  endDate: z
    .date()
    .min(new Date(new Date().setHours(0, 0, 0, 0)), "End date cannot be in the past")
    .optional(),
  url: z.url().optional(),
  autoCollect: z.boolean(),
  /** The game fans collect it with in AR (null = no game); left out = unchanged. */
  collectGame: collectGameInput,
  multiPin: z.boolean().optional(),
  pinRemainingLimit: z.number().optional(),
  /** General (OTHER), Event or Landmark; left out = unchanged. */
  type: z.enum(PinTypeEnum).optional(),
  /** New pin look; left out = unchanged. */
  look: pinLookInputSchema.optional(),
  /** New map layer (docs/layers; null = a regular pin); left out = unchanged. */
  layerId: layerIdInput,
});
