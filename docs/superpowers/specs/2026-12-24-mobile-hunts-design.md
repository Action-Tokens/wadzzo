# Treasure hunts in the mobile app — design

**Asked for (2026-12-24):** "now add on the mobile app … so that i can test on real phone".
Owner's choices: same as the website; test hunt from Arnob/IH Test Brand; test on the phone's
dev build, served from this Mac.

## Intent

Fans on the phone play the same treasure hunts as on the website (`docs/hunts/README.md`, "For the
fan"): see a hunt on the map, open it, start it, walk to each spot, capture each spot's puzzle
piece in the camera, watch the puzzle fill, and claim the reward at the end.

## Goals

- Map: every live hunt near the fan drawn as its dashed way, one puzzle piece per spot (number,
  tick when found, faded while waiting) and a blue flag with the hunt's name at the start that
  opens it. A hunt spot is never drawn as a coin.
- A **Hunts** shortcut under Events on the map; a Hunts list (Near you / Mine).
- A hunt page: paper map with progress, distance and time, the puzzle, the reward, the spots
  with their clues, and one action: Start hunt (sign-in), Open camera / Directions, Claim reward.
- Camera: the next spot of each hunt shows as a 3D puzzle piece with the spot's picture (not a
  coin); the clue to the next spot at the top; the puzzle in the corner (tap to enlarge); a
  captured piece flies into the puzzle; the finish sheet once, with Claim reward.
- Hunt spots that are not the fan's next one: locked on the map sheet and the nearby rail, no
  "in range" buzz, never auto-collected.

## Non-goals

- No server change: the existing `/api/mobile/v1/hunts…` routes already give everything. The
  `/trails…` routes and every other contract stay as they are.
- No "Send it to my wallet" on the phone: the app has no wallet-claim flow at all (the web signs
  with a wallet; the mobile API has no such route). On the phone, a claimed reward is in the
  fan's collection; the button opens it there.
- No new native module (the dev build on the phone must keep working): drawing uses
  `react-native-svg`, `@rnmapbox/maps` lines and Viro's `ViroPolygon`, all in the build already.

## Approaches

1. **Copy the web's rules and drawings into the app (picked).** The app is not part of the pnpm
   workspace (Metro wants its own npm `node_modules`), and its other shared logic is already
   "ported verbatim" with a note to keep in sync. Same here: `cutPuzzle`, `paperLayout` and the
   hunt rules are copied as pure files.
2. Make the app import `@wadzzo/geo` through Metro `watchFolders`. Saves a copy, but changes how
   the app is bundled for every screen, a risk for one feature.
3. Ask the server for ready-made piece pictures. Needs new routes and image work; no gain.

## How

- `src/lib/hunts/` — `puzzle.ts` (copy of `packages/geo/src/puzzle.ts`), `paper.ts` (copy of
  `paperLayout` from `packages/geo/src/hunt-paper.ts`), `rules.ts` (copy of the rules in
  `apps/ar/src/lib/ar/hunts.ts`), `types.ts` (`FanHunt`), `api.ts` (queries, start, claim, and the
  "hunt opened last" store, kept on the phone).
- `ArPin.hunt` (already sent by the server) is added to the app's pin type.
- Camera piece: `ViroPolygon` with the piece's outline, textured with the spot's picture (checked
  first, as every AR texture is), facing the viewer and swaying a little; card text says
  "SPOT n OF m" and the hunt's name; no card while the fan is playing it (the clue is on screen).
- Phone run: `npx expo start` from `apps/mobile` with `EXPO_PUBLIC_API_URL=https://app.wadzzo.com`
  so the phone talks to production and finds "Savar Puzzle Walk".

## Left to the builder

Exact spacing and animation timings follow the website's (`PIECE_FLIES_MS` 1.9 s, piece flies from
the middle of the screen).
