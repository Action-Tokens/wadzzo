# Collect games

A pin is collected in the AR view with a tap on **Collect**. A brand can add a game to it on the pin
or hotspot form (**Collect** → **Collect game**): the fan then has to win the game to collect the pin.

| Choice           | Stored in `collectGame` | What the fan plays                                          |
| ---------------- | ----------------------- | ----------------------------------------------------------- |
| No game          | `NULL`                  | Nothing: a tap on Collect. Every older pin is this.         |
| Surprise me      | `surprise`              | One of the games, always the same one for the same pin      |
| Net launcher     | `sling`                 | Pull the sling back, throw a net over the drifting pin      |
| Peg drop         | `plinko`                | Drop the pin through the pegs into a WIN cup                |
| Safe cracker     | `safe`                  | Turn the dial, feel for three numbers                       |
| Vault crane      | `crane`                 | Move the claw, let go to grab the pin as it rides past      |
| Ice breaker      | `ice`                   | Tap the glowing crack until the ice bursts                  |
| The mint         | `mint`                  | Tap when the ring of light meets the gold line, three times |
| Three domes      | `domes`                 | Follow the dome the pin is under, then tap it               |
| Tower            | `tower`                 | Drop sliding slabs on each other, up to the pin             |
| Excavation       | `dig`                   | Rub the earth away until the pin is free                    |
| Cipher rings     | `rings`                 | Turn three rings until the gold bars point up               |
| Peg wheel        | `wheel`                 | Fire six pegs into a turning wheel, none touching           |
| Soft landing     | `lander`                | Hold to fly the pin down onto the pad, gently               |
| Tone lock        | `tones`                 | Repeat the notes: three short rounds                        |
| Labyrinth        | `maze`                  | Tilt the board, roll the pin past three holes into the cup  |
| Long slide       | `slide`                 | Flick the pin up a lane so it stops in the circle           |
| Mosaic           | `mosaic`                | Slide eight tiles until the pin's picture is whole          |
| Light path       | `mirrors`               | Turn mirrors until the beam reaches the pin                 |
| Foundry          | `foundry`               | Pour gold into the mould, stop between the marks            |
| Unseal           | `peel`                  | Peel the foil off the pin, slowly                           |
| Assay scale      | `balance`               | Put weights in the pan until it is level                    |
| Gear train       | `gears`                 | Put the two right gears in place                            |
| Patch panel      | `patch`                 | Drag four cables to the sockets that make five              |
| Float tank       | `float`                 | Hold and let go to keep the pin in a moving band            |
| Deep winch       | `winch`                 | Turn a wheel to haul the pin up, smoothly                   |
| Polishing wheel  | `polish`                | Hold the pin to a wheel, back off before it overheats       |
| Pressure lock    | `pressure`              | Tap to keep a needle in the green, three times              |
| Lock pick        | `lockpick`              | Lift the bolt that shakes to the line, four times           |
| Signal tuner     | `tuner`                 | Set three faders until two waves match                      |
| Spot the genuine | `belt`                  | Tap three real pins among the copies                        |
| Restoration      | `restore`               | Put the five broken pieces back together                    |

## Rules

- Hunt spots have no game: they stay puzzle pieces.
- Auto-collect pins are still collected from the map. Taken by hand in AR, they open their game if they have one.
- Tries are unlimited. After 3 misses or 30 seconds the fan is offered "Hold to catch it", which is
  also what a phone without 3D gets.
- Sign-in and location are checked before the game opens.
- A win is not proof of anything. The server checks distance, stock and repeats on every collect, as
  before. If that fails after a win, the button says "Try again" and doesn't replay the game.
- A hotspot's game is copied to every drop it makes. Changing it changes the drops in the chosen scope.
- Pins made by the event finder and bulk upload have no game.
- In the brand assistant's chat a person can ask for a game on new or existing pins and hotspots, or
  take it away; the confirm card has the same dropdown. It never adds one unasked, and a game turns
  auto-collect off. On a hotspot it applies to drops from then on.

## Where things are

- `packages/ar-core/src/ar/games.ts`: the list, and the rule that picks a pin's game.
- `packages/pin-games`: the games (three.js, no React). `playPinGame(host, options)`.
- Web AR: `apps/ar/src/components/ar/PinGame.tsx`, told how the phone is held by `lib/ar/view.ts`.
- Phone app: `apps/mobile/src/components/ar/PinGame.tsx` opens `/play` on the AR site in a clear
  WebView over the camera. If the page can't open, a "hold the pin" game built into the app is used.
- Brand form: `apps/brand/src/components/pins/collect-game-field.tsx`.
- Assistant: `apps/express-wadzzo/src/agent/tools/propose.ts` (what it can ask for), `prompt.ts` (when),
  `packages/api/src/brand/server/agent/actions.ts` (what a confirmed card does) and the worker's
  `create-pins-worker.ts`. The worker knows the list of games too, so redeploy it when one is added.

## In the world, not on the screen

The game is put about 2 m in front of the fan when it opens and then stays at that spot
(`packages/pin-games/src/anchor.ts`): `playPinGame` takes a `view` function that says which way the
phone looks, and moves the 3D camera to match. Turned away, the fan sees an arrow back to the game
and a "Bring it here" button.

- **Web**: a browser only knows how the phone is turned, not where it is. The game holds its
  direction, but walking doesn't bring it closer.
- **Phone app**: the AR engine knows the position too, so the fan can walk round the game. The app
  sends it to `/play` with `window.wadzzoView(position, forward, up)`.
- **No motion data**: the game stays straight ahead.

## Add a game

1. Add it to `PIN_GAMES` in `games.ts`.
2. Write it in `packages/pin-games/src/games/` and add it to `GAMES` in `index.ts`. When
   `ctx.seeThrough` is true, leave out floors and walls: the camera is behind it. Use `lights.ts`
   for the shared look (dark frame, neon edge, lit sign, running bulbs). Build it round
   (0, 0, 0) facing +z; the 3D camera moves with the phone, so don't move it yourself.

No database change and no app release are needed.

## Deploying the first version

Run `packages/db/prisma/sql/2026-12-26-collect-game.sql` on every database **before** the deploy.
Phone app versions from before this keep the plain Collect button.
