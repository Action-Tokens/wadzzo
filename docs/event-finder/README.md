# Auto event pins (event finder)

Admins set up a daily event search for a brand and an area (Admin → Auto event pins). Every day the
worker finds upcoming events there and drops a **live event pin** for the brand at each venue. The
same event is never pinned twice.

## What happens each day

1. **When.** The worker looks every 15 minutes (`event_finder` in
   `apps/express-wadzzo/src/workers/schedule.ts`) and runs each watch whose `nextRunAt` has come:
   once a day at `runHour` in the watch's `timeZone`. "Run now" in the admin runs one at once
   without moving its daily time. A failed search (Gemini or Google down) tries again in an hour.
2. **Find.** One Gemini call with Google Search (platform `GEMINI_API_KEY`; the platform OpenAI web
   search if there is none) for up to 25 events in `areaName`, starting within 45 days
   (`findPlacedEvents` in `apps/express-wadzzo/src/agent/web.ts`). The interests are the query;
   none means all kinds of events. Logged in AI usage as `agent.events` for the brand.
3. **Place exactly.** Google Maps: the street address when it geocodes to a spot (not a whole
   town or street), else the venue by name (Places) if it's in the event's town. Never the
   model's coordinates, never a town centre. Answers are cached 30 days (GeoCache), so a venue
   is looked up once.
4. **Skip.** Events outside `radiusKm` of the area's centre; events already pinned for the brand
   (`FoundEvent`: same fingerprint, or same day + within 300 m + similar title); spots where the
   brand already has a pin within 75 m ending on the event's days; anything past `maxPinsPerRun`
   (soonest first; the rest wait for the next run).
5. **Pin.** One transaction per event (`apps/express-wadzzo/src/lib/event-finder.ts`):
   - a `FoundEvent` record (unique per brand + fingerprint, so two runs can't both pin it);
   - the brand's `CreatorEvent` (title, description, dates, venue, address, link);
   - an `EVENT` pin (`LocationGroup`) linked to it: **approved** (no review), shown from now until
     the end of the event's last day in the area's time zone, one location exactly at the venue,
     `radius` 75 m (fans collect within the app's 75 m capture radius), `collectionLimit`
     (999999 = unlimited), `autoCollect` off, the watch's layer, the brand image as its picture.
6. **Summary.** `lastRunSummary` (found, pinned, duplicates, outside, left for tomorrow, the new
   pins) is shown on the admin card.

The fingerprint is the simplified title + start day + the spot rounded to ~100 m. Records stay when
a pin is deleted, so a deleted event never comes back. Each date of a recurring event (a weekly
market) is its own event and pin.

## Who can do what

Partner admins see and manage their own platform's watches; Wadzzo admins every platform's
(`packages/api/src/brand/routers/admin/event-finder.ts`, tested in
`__tests__/event-finder-access.test.ts`). Every change is in the audit log (`eventFinder.*`).

## Deploying

1. Run `packages/db/prisma/sql/2026-12-10-event-finder.sql` on each database (additive, safe to
   run twice).
2. Deploy the worker with `GEMINI_API_KEY` (and `GOOGLE_MAP_API_KEY`) set, then the brand app.

## Cost

Per watch per day: one Gemini call (5,000 Google searches a month free on Gemini 3 models, then
about $14 per 1,000) plus Google Maps lookups for venues not seen in the last 30 days (10,000
address lookups a month free).
