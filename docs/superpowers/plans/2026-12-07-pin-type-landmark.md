# Pin type General / Event + Landmark tick — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Pin forms offer General / Event plus a "Landmark — never expires" tick (end = start + 100 years, shown as "No expiry date"), with Details / Look / Collect / Schedule in the same order everywhere.

**Architecture:** Pure rules (labels, choices, 100-year end, "no expiry" check) live in `packages/schemas/src/pin-kind.ts` with unit tests. One shared `PinKindField` (type picker + optional Landmark tick) and a `MultiPinRow` replace the Select blocks and `PinTypeToggles` in the brand forms. No API or database change.

**Tech Stack:** Next 16 brand portal (react-hook-form, zod), ar embed, vitest.

**Spec:** `docs/superpowers/specs/2026-12-07-pin-type-landmark-design.md`

## Global Constraints

- No database or API change; `PinType` keeps all six values.
- Picker choices: `OTHER` shown as **General**, `EVENT` as **Event**. Bounty / Experience / Launch only appear for a pin that already has one.
- Tick copy: label "Landmark", hint "A permanent place. It never expires."
- Ticked: type `LANDMARK`, end = start + 100 calendar years, picker hidden, Schedule's Ends reads **No expiry date (Landmark)**. Unticked: type `OTHER`, end = start + 1 day.
- Display rule: an end date 50+ years after now reads **No expiry date**.
- Tab order everywhere: Details (title, description, image, link, type + tick, tags), Look, Collect (manual/auto, reward…, multi pin), Schedule (starts, ends). No "Advanced Settings" heading.
- Never add Claude attribution to commits.

## Review Focus

1. **Start date changes while Landmark is ticked** — the end must follow (start + 100 y), or the pin silently ends 100 y after the *old* start. Test: `landmarkEnd` used on every start change (Task 2 effect; helper tested in Task 1).
2. **Editing an existing landmark whose end is < 50 y away** — tick shows on (type decides), saving sets end = start + 100 y. Covered by `isLandmark` reading type, not date (Task 1).
3. **A template saved as Landmark** — no `durationMinutes` (5-year cap would reject 100 y), and applying it gives a 100-year end. Tests in Task 1 (mapping).
4. **Existing BOUNTY / EXPERIENCE / LAUNCH pin opened in Edit** — the picker must still show its type, not a blank select. Test: `pinKindChoices("LAUNCH")` (Task 1).
5. **Hotspot forms** — no tick, and a hotspot template with type LANDMARK still shows a sensible picker (LANDMARK included as current). Covered by `pinKindChoices`.

---

### Task 1: Pin-kind rules + template mapping

**Files:**
- Create: `packages/schemas/src/pin-kind.ts`, `packages/schemas/src/__tests__/pin-kind.test.ts`
- Modify: `apps/brand/src/features/pins/templates/mapping.ts`
- Create: `apps/brand/src/features/pins/templates/__tests__/mapping.test.ts`

**Interfaces — Produces** (`@wadzzo/schemas/pin-kind`):
- `LANDMARK_YEARS = 100`, `NO_EXPIRY_YEARS = 50`
- `landmarkEnd(start: Date): Date` — same moment, 100 calendar years later
- `dayAfter(start: Date): Date` — start + 24 h
- `hasNoExpiry(end: Date | string | null | undefined, now?: Date): boolean` — end ≥ now + 50 calendar years
- `pinTypeLabel(t: string): string` — `OTHER` → "General", else "Event", "Landmark", "Bounty"…
- `pinKindChoices(current?: string): string[]` — `["OTHER", "EVENT"]`, plus `current` when it's another non-LANDMARK type
- `isLandmark(t?: string | null): boolean`

- [ ] Step 1: tests — `landmarkEnd(new Date(2026,11,7,9,30))` → 2126-12-07 09:30 local; `dayAfter`; `hasNoExpiry` true at +50 y, false at +49 y and for null; `pinTypeLabel("OTHER") === "General"`, `"EVENT" → "Event"`; `pinKindChoices()` = `["OTHER","EVENT"]`, `pinKindChoices("LAUNCH")` = `["OTHER","EVENT","LAUNCH"]`, `pinKindChoices("LANDMARK")` = `["OTHER","EVENT"]`.
- [ ] Step 2: mapping tests — `pinFormToTemplate({type:"LANDMARK", startDate, endDate: landmarkEnd(start)}, …)` has no `durationMinutes` even when `opts.durationMinutes` is given; `templateToPinForm({type:"LANDMARK"}, now)` gives `startDate = now`, `endDate = landmarkEnd(now)`; non-landmark behaviour unchanged.
- [ ] Step 3: run `pnpm -C packages/schemas test` and `pnpm -C apps/brand exec vitest run src/features/pins/templates` → FAIL (missing module / wrong values).
- [ ] Step 4: implement `pin-kind.ts`; in `mapping.ts` drop `durationMinutes` for landmarks and set landmark dates in `templateToPinForm`.
- [ ] Step 5: tests pass; commit `feat(schemas): pin kind rules; landmark templates never expire`.

### Task 2: Shared form parts

**Files:** Modify `apps/brand/src/components/pins/pin-form-parts.tsx`

**Interfaces — Produces:**
- `PinKindField({ landmark }: { landmark: boolean })` — reads `type`, `startDate`, `endDate` from form context. Picker = `pinKindChoices(type)` with `pinTypeLabel`; when `landmark` it renders a Switch row ("Landmark" / "A permanent place. It never expires.") that sets type + end as in Global Constraints (`shouldDirty`), hides the picker while on, and keeps `endDate = landmarkEnd(startDate)` while on when `startDate` changes.
- `MultiPinRow()` — the Multi pin switch row with no heading. `PinTypeToggles` is removed.
- `LandmarkEnds()` — the read-only "Ends · No expiry date (Landmark)" field for Schedule.

- [ ] Step 1: implement; `pnpm -C apps/brand exec tsc --noEmit` shows errors only where `PinTypeToggles` is still imported (fixed in Tasks 3–4).
- [ ] Step 2: commit together with Task 3.

### Task 3: Pin forms (new pin / template editor, edit pin, admin new pin)

**Files:** Modify `features/pins/new-pin-page.tsx`, `features/pins/edit-pin-page.tsx`, `features/admin/new-pin-page.tsx`

- [ ] Step 1: new-pin-page — sections in order Details (title, description, image, link [+ radius in card], `PinKindField landmark`, `TagsSection`), Look, Collect ("How fans collect it" mode toggle + `CollectionInputs` + `MultiPinRow` in one Collect section), Schedule (Starts; Ends or `LandmarkEnds`). Template editor: "How long each pin runs" shows "No expiry date" for a landmark and saves without `durationMinutes` (Task 1). Fill with AI: `setValue("type", r.type)` then when LANDMARK set `endDate = landmarkEnd(start)` (the tick follows type). Summary: Type via `pinTypeLabel`, Ends "No expiry date" when landmark.
- [ ] Step 2: edit-pin-page — Details gains `PinKindField landmark` (replaces the Select); order Details, Look, Collect, Schedule; Schedule Ends uses `LandmarkEnds` when landmark.
- [ ] Step 3: admin new-pin-page — same sections and parts.
- [ ] Step 4: `pnpm -C apps/brand exec tsc --noEmit` clean for these files; lint the changed files; commit `feat(brand): pin forms: General/Event, Landmark tick, one section order`.

### Task 4: Hotspot forms

**Files:** Modify `features/pins/new-hotspot-page.tsx`, `features/pins/edit-hotspot-page.tsx`, `features/admin/new-hotspot-page.tsx`

- [ ] Step 1: replace each Pin type Select with `PinKindField landmark={false}`, `PinTypeToggles` with `MultiPinRow` (inside the Collect section); Summary type via `pinTypeLabel`.
- [ ] Step 2: brand tsc clean (whole app); commit `feat(brand): hotspot forms offer General/Event`.

### Task 5: "No expiry date" and "General" everywhere it's shown

**Files:** Modify `features/pins/list-view.tsx`, `components/modals/pin-detail-modal.tsx`, `features/agent/cards/proposal-forms.tsx` (labels), `packages/schemas/src/embed.ts`, `packages/ar-core/src/embed/config.ts`, `apps/ar/src/app/(bare)/embed/[id]/EmbedClient.tsx`, plus any other brand place that formats a drop's end date (grep `endDate)` in `apps/brand/src`).

- [ ] Step 1: test in `packages/schemas/src/__tests__/pin-kind.test.ts` (or the embed test): `PIN_TYPE_LABEL.OTHER === "General"`; run → FAIL; change both label maps → PASS.
- [ ] Step 2: list-view end dates, pin detail end date: `hasNoExpiry(end) ? "No expiry date" : fmt(end)`; embed: no "Ends in …" when `hasNoExpiry`; type labels via `pinTypeLabel`.
- [ ] Step 3: all suites (`schemas`, `api`, `brand`, `ar`) + tsc (`schemas`, `ar-core`, `brand`, `ar`) + lint changed files; commit `feat: no-expiry pins read "No expiry date"; Other reads General`.
