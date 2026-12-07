# Pin type: General / Event, and a Landmark tick (no expiry)

Status: approved by the owner on 2026-12-07 (short design: a small change).

## Why

Creating a pin should be simple enough for anyone ("even a 5 year old"). The Pin type dropdown
offered six types, but brands only use three (production, live drops: Other 681, Landmark 209,
Event 31; Bounty, Experience and Launch 0). Landmarks are permanent places: 207 of the 209 live
landmark drops already end 50+ years out, set by hand. The form's sections are also out of
order: "How fans collect it" comes before Details on the full page, Tags and Multi pin sit under
the Schedule tab inside a stray "Advanced Settings" heading, and the Edit pin page uses another order.

## What changes

- **Pin type** offers **General** (the `OTHER` value, relabelled) and **Event**. Bounty,
  Experience and Launch leave the picker (the enum stays; nothing in the database changes).
- **Landmark** is a tick under the type: "Landmark: a permanent place. It never expires."
  Ticked: the type is `LANDMARK`, the General / Event choice hides, and the end date is set to
  the start date plus 100 years. Schedule then shows **Ends: No expiry date (Landmark)** instead of
  the end date field. Unticked: the type goes back to General and the end date to the start plus
  one day (the brand can change it).
- **One section order** for New pin, Edit pin and the template editor, matching the card tabs
  (revised 2026-12-07 after seeing the card: Details was twice as long as the other tabs):
  - Details: Fill with AI (folded to one row in a map card), title, description, link, tags.
  - Look: cover image, then the pin look.
  - Collect: manual / auto collect, radius (map card), reward / amount / number of pins / limit /
    tier (new pin) or collections left (edit), multi pin.
  - Schedule: starts, ends (or "No expiry date"), then pin type + the Landmark tick (it decides
    the end date). The template editor's run length lives here too.
  The "Advanced Settings" heading goes; Multi pin is a plain row in Collect. In a card, a section
  heading that only repeats its tab's name is left out.
- **Templates**: a landmark template saves no run length and makes landmark pins (end = start +
  100 years); its "How long each pin runs" shows "No expiry date".
- **Fill with AI**: if it picks Landmark, the tick turns on.
- **Hotspot forms** (new and edit, brand and admin) get the General / Event picker without the tick
  (hotspot drops are short-lived by design), and the same four sections: Details (title,
  description, link, layer on edit), Look (cover image + pin look), Collect (manual / auto, limits,
  multi pin), Schedule (dates, drop frequency, how long each pin stays, then pin type).
- Trail stops (the quick "New stop" dialog) and events keep their own short layouts: a stop runs
  until its trail ends and has no type picker.
- **Showing "No expiry date"**: anywhere the portal shows a drop's end date (pins list, pin review),
  an end date 50+ years away reads "No expiry date" instead of "2126". This also covers the
  Clinton drops extended by hand. The website embed hides "Ends in …" for them.
- Labels elsewhere: "Other" reads "General" (embed type chips, redeem page wording unchanged).

## Approaches considered

1. **Tick beside the type in Details (chosen).** Landmark is about what the pin is; Schedule only
   reflects it. Matches the owner's ask ("landmark skip from the selection … a tick option").
2. Tick in Schedule, next to the dates. Closer to the effect (expiry), but splits "what kind of pin"
   across two sections and leaves Event/General without its third option nearby.
3. Keep Landmark in the dropdown and auto-fill the end date. Fewer changes, but not what was asked,
   and a dropdown that silently rewrites a date is harder to understand.

## Constraints

- No database or API change: `PinType` keeps all six values; the API already accepts any end date.
- Existing pins keep their type. An existing Bounty/Experience/Launch pin opened in Edit shows its
  type read-only (it can be changed to General or Event).
- The 2 live landmark drops that end within 50 years are left as they are; editing one shows the
  tick on, and saving sets its end date to 100 years after its start.

## Left to the builder

- Exact component split (a shared `PinKindField` in `components/pins/pin-form-parts.tsx` is the
  expected shape), and pure helpers (100-year end date, "no expiry" check, labels) in
  `packages/schemas` with unit tests, since apps/brand has no DOM test library.
