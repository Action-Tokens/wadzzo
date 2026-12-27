import { PIN_GAME_IDS, SURPRISE_GAME } from "@wadzzo/ar-core/ar/games";
import { z } from "zod";

/** The collect game a brand picked (docs/collect-games). */
export const collectGameSchema = z.enum([...PIN_GAME_IDS, SURPRISE_GAME]);

/** For the assistant, which names the games to the person. */
export { collectGameLabel, PIN_GAMES } from "@wadzzo/ar-core/ar/games";

/** On a form or an edit: null = no game; left out = unchanged (or none when new). */
export const collectGameInput = collectGameSchema.nullable().optional();
export type CollectGameInput = z.infer<typeof collectGameInput>;
