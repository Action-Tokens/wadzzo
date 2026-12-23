# Step-by-step panels Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The floating panels on /pins become step-by-step (Back / Next, final actions last).
Required boxes look required and show errors. Hunts get a spot order choice, and a clear
optional reward that can be a newly uploaded image, video, audio or 3D item.

**Architecture:**
- **Shared frame.** `FormCardLayout` in `apps/brand/src/ui/form-page.tsx` already turns
  `cardTabs` into tabs for every pin and hotspot panel. It becomes a step frame, driven by a
  small pure helper (`ui/steps.ts`) and two exported parts (`StepHeader`, `StepFooter`). The
  hunt maker reuses those parts.
- **Per-step checks.** Each react-hook-form panel passes
  `validateStep = (id) => trigger(FIELDS[id])`, with the field lists kept in plain `.ts` files
  so node tests can check them.
- **Box styling.** `Field` owns the required / optional / error look for every form.

**Tech Stack:** Next 16, React 19, react-hook-form + zod, zustand (hunt maker), tRPC 11,
Prisma 7, Vitest (brand: node only, no DOM library), Tailwind 4.

**Spec:** `docs/superpowers/specs/2026-12-23-step-panels-design.md`

## Global Constraints

- Owner rule: do not commit or push unless the owner asks. "Commit" steps below are
  checkpoints: run the checks instead and leave the work uncommitted.
- Never add a Claude co-author line or attribution anywhere.
- Edit only `apps/brand` and the shared packages it uses (`packages/schemas`, `packages/api`).
  The AR app already honours `Hunt.order`.
- No Prisma migration: `Hunt.order` exists (`ORDERED | ANY`, default `ORDERED`).
  Never run `prisma format`.
- Copy, verbatim from the spec:
  - progress: "Step 2 of 4 · Look";
  - buttons: **Back**, **Next**, **Save draft**, **Create pin**, **Create hotspot**,
    **Create map**, **Send for review**, **Save changes**;
  - spot order choices: **In order (1 → 2 → 3)** (default) and **Any order**;
  - reward choices: **No reward** (default), **An item from your store**, **Upload new**;
  - field tags: "Required" and "(optional)".
- Steps stay mounted (hidden, not unmounted), so typed work is never lost.
- Edit panels (edit pin, edit hotspot, a saved hunt) show **Save changes** on every step.
- Required border: the stronger foreground border, not brand green. Errors: destructive red.
- Plain, simple English in every label and message (the owner is not a native speaker).

## Review Focus

1. A required field that belongs to no step is only checked by the final Create, so the error
   lands on a step the user already passed. Task 4 tests that every required field is listed in
   a step.
2. On the last step, Create finds a problem on an earlier step: that step must open, with the
   red box visible. The existing `openProblemTab` behaviour must keep working. Task 2 keeps it
   and checks it in the browser.
3. Upload new reward: the wallet signature is declined or fails. No reward may be set, and the
   cancel call must run. Task 7 tests the pure part and walks it in the browser.
4. An old hunt saved before this change has no `order` in its input. It must load as
   **In order**. Task 5 tests the default.
5. The edit panel shows Save changes on every step, and pressing it on step 1 must still check
   all steps. Task 2 sends the full form submit, not the step check.

---

### Task 1: Step logic

**Files:**
- Create: `apps/brand/src/ui/steps.ts`
- Test: `apps/brand/src/ui/steps.test.ts`

**Interfaces:**
- Produces:
  - `type Step = { id: string; label: string }`
  - `stepNav(steps: Step[], current: string): { index: number; total: number; label: string; prev: string | null; next: string | null; isFirst: boolean; isLast: boolean }`
  - `progressText(steps: Step[], current: string): string`, which gives "Step 2 of 4 · Look".
  - `canOpenStep(steps: Step[], reached: string, target: string): boolean`, true when the
    target is at or before the furthest step reached.

- [ ] **Step 1: Write the failing tests.** With
  `S = [details, look, collect, schedule]` (labels Details, Look, Collect, Schedule):
  - `stepNav(S,"look")` is `{index:1,total:4,label:"Look",prev:"details",next:"collect",isFirst:false,isLast:false}`;
  - `stepNav(S,"schedule").isLast === true` and its `next === null`;
  - `progressText(S,"look") === "Step 2 of 4 · Look"`;
  - an unknown id falls back to the first step;
  - `canOpenStep(S,"collect","look") === true` and `canOpenStep(S,"look","schedule") === false`.
- [ ] **Step 2:** Run `pnpm --filter @wadzzo/brand exec vitest run src/ui/steps.test.ts`.
  Expected: FAIL (module missing).
- [ ] **Step 3:** Implement `ui/steps.ts`.
- [ ] **Step 4:** Rerun. Expected: PASS.

### Task 2: The step frame for map panels

**Files:**
- Modify: `apps/brand/src/ui/form-page.tsx`

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - `FormPage` gains `validateStep?: (stepId: string) => Promise<boolean>` and
    `saveOnEveryStep?: boolean`. `cardTabs` keeps its name and shape and now means steps.
  - Exported `StepHeader({ steps, current, reached, onOpen })`: the progress text, a thin bar,
    and step chips. A chip can be opened when `canOpenStep` allows it.
  - Exported `StepFooter({ isFirst, isLast, onBack, onNext, nextBusy, actions, saveOnEveryStep })`:
    - **Back** shows unless `isFirst`.
    - **Next** shows unless `isLast`.
    - `actions` show when `isLast || saveOnEveryStep`.
    - **Next** is `type="button"`.

- [ ] **Step 1:** In `FormCardLayout`:
  - Replace the Tabs bar with `StepHeader`.
  - Track `reached` (the furthest step).
  - **Next** awaits `validateStep?.(current) ?? true`. If false, it stays on the step and
    scrolls to the first `[aria-invalid=true], p.text-destructive` in the body. If true, it goes
    to `next` and raises `reached`.
  - Keep the submit handler and `openProblemTab`. When a problem tab opens, raise `reached` to
    at least it.
  - The footer becomes `StepFooter`. The page layout (no card) is unchanged.
- [ ] **Step 2:** Run `pnpm --filter @wadzzo/brand exec tsc --noEmit`. Expected: 0 errors.
  The panels still work with no `validateStep` (Next always moves on).

### Task 3: Required, optional and error look in `Field`

**Files:**
- Create: `apps/brand/src/ui/field-state.ts`
- Test: `apps/brand/src/ui/field-state.test.ts`
- Modify: `apps/brand/src/ui/form-page.tsx` (`Field`)

**Interfaces:**
- Produces:
  - `fieldState({ required?: boolean; optional?: boolean; error?: string }): { tag: "Required" | "(optional)" | null; tone: "required" | "optional" | "invalid" }`
  - `Field` gains `optional?: boolean`. It defaults to `!required`; pass `optional={false}` for a
    control that always has a value (a switch or a radio group) so it gets no tag.

- [ ] **Step 1: Write the failing tests:**
  - `{required:true}` gives `{tag:"Required",tone:"required"}`;
  - `{}` gives `{tag:"(optional)",tone:"optional"}`;
  - `{optional:false}` gives `{tag:null,tone:"optional"}`;
  - `{required:true,error:"Add a title"}` gives `{tag:"Required",tone:"invalid"}`.
- [ ] **Step 2:** Run the test. Expected: FAIL.
- [ ] **Step 3:** Implement `fieldState`. Then in `Field`:
  - Render the tag after the label. "Required" is a small pill; "(optional)" is muted.
  - Wrap `children` in a div with `data-tone`.
  - Style the inner `input, textarea, [data-slot=select-trigger]` with Tailwind arbitrary
    variants:
    - required: `border-foreground/40`, `border-2`;
    - optional: `border-foreground/15`;
    - invalid: `border-destructive` and a `ring-destructive/15` ring.
  - Set `aria-invalid` on the control with `htmlFor` (via `document.getElementById` in an
    effect).
  - The red star goes; the tag replaces it.
- [ ] **Step 4:** Rerun the test. Expected: PASS. Run brand `tsc`. Expected: 0.

### Task 4: Wire the pin and hotspot panels

**Files:**
- Create: `apps/brand/src/features/pins/step-fields.ts`
- Test: `apps/brand/src/features/pins/step-fields.test.ts`
- Modify: `new-pin-page.tsx`, `edit-pin-page.tsx`, `new-hotspot-page.tsx`,
  `edit-hotspot-page.tsx` (in `features/pins`), and any `<Field>` that wraps a switch or radio
  group (add `optional={false}`).

**Interfaces:**
- Produces:
  - `PIN_STEP_FIELDS`, `EDIT_PIN_STEP_FIELDS`, `HOTSPOT_STEP_FIELDS`,
    `EDIT_HOTSPOT_STEP_FIELDS`, each a `Record<"details"|"look"|"collect"|"schedule", string[]>`
    of form field names. Location fields (lat/lng, area) belong to `details`.
  - The field lists are read off each form's sections (the `tab=` each field sits in).

- [ ] **Step 1: Write the failing tests.** For each of the four schemas (`createPinFormSchema`,
  the update pin schema, `createHotspotFormSchema`, `updateHotspotFormSchema`): parse `{}`, and
  every top-level path in the zod issues must be in the union of that form's step lists.
  Name: "every field that can be wrong is checked by a step".
- [ ] **Step 2:** Run the test. Expected: FAIL (module missing).
- [ ] **Step 3:** Write the four maps. In each page, pass:
  - `validateStep={(id) => trigger(MAP[id] as never)}`;
  - `saveOnEveryStep` on the two edit pages.

  Confirm the last-step buttons read **Create pin** / **Create hotspot**. The edit pages use
  **Save changes**.
- [ ] **Step 4:** Rerun. Expected: PASS. Run brand `tsc` and `eslint` on the changed files.
  Expected: 0 errors.

### Task 5: Hunt spot order

**Files:**
- Modify:
  - `packages/schemas/src/hunt.ts` (save schema)
  - `packages/api/src/brand/server/hunts.ts` (save uses `input.order`; read returns `order`)
  - `apps/brand/src/features/hunts/maker-store.ts` (`HuntDraft.order`, `newDraft`, load)
- Test:
  - `packages/schemas/src/__tests__/hunt.test.ts`
  - `packages/api/src/brand/__tests__/hunts.db.test.ts`

**Interfaces:**
- Produces:
  - `HUNT_ORDERS = ["ORDERED","ANY"] as const`; `type HuntOrder`.
  - The save schema adds `order: z.enum(HUNT_ORDERS).default("ORDERED")`.
  - `HuntDraft.order: HuntOrder`. The `huntKey` / dirty check includes `order`.

- [ ] **Step 1: Write the failing tests:**
  - schemas: "an old hunt with no order saves as in order"
    (`parse(base).order === "ORDERED"`);
  - schemas: "keeps any order" (`"ANY"` is accepted);
  - schemas: "refuses an unknown order" (`"RANDOM"` fails);
  - api (db): saving with `order:"ANY"` stores `ANY`, and reading the hunt back returns
    `order:"ANY"`.
- [ ] **Step 2:** Run
  `pnpm --filter @wadzzo/schemas exec vitest run src/__tests__/hunt.test.ts`. Run the api db
  test with `HUNT_TEST_DATABASE_URL` set to the local `hunt_test` database, as its header says.
  Expected: FAIL.
- [ ] **Step 3:** Implement it. The Details step gains a "Spot order" radio group with the two
  choices from Global Constraints. It is disabled when the hunt is locked.
- [ ] **Step 4:** Rerun both tests. Expected: PASS.

### Task 6: Hunt maker as steps

**Files:**
- Create: `apps/brand/src/features/hunts/hunt-steps.ts`
- Test: `apps/brand/src/features/hunts/hunt-steps.test.ts`
- Modify: `apps/brand/src/features/hunts/hunt-maker.tsx`

**Interfaces:**
- Consumes: `StepHeader` and `StepFooter` (Task 2), and `HuntDraft` (Task 5).
- Produces:
  - `HUNT_STEPS: Step[]`: map "Map", details "Details", spots "Spots", reward "Reward".
  - `huntStepProblems(draft: HuntDraft, step: string, rewardChoice: RewardChoice): string[]`:
    - map: "Place the start on the map" when there is no start; "Add at least 2 spots" when
      there are fewer than 2.
    - details: "Add a name" when the trimmed title is empty; "The end must be after the start"
      when the dates are wrong.
    - spots: nothing.
    - reward: "Pick an item" when the choice is store and none is picked; "Create the item
      first" when the choice is upload and no item exists yet.

- [ ] **Step 1: Write the failing tests:**
  - a new draft on map gives both map messages;
  - a start and 2 spots give `[]`;
  - details with title "  " gives `["Add a name"]`;
  - reward with choice "none" gives `[]`;
  - reward with choice "store" and `reward:null` gives `["Pick an item"]`.
- [ ] **Step 2:** Run the test. Expected: FAIL.
- [ ] **Step 3:** Implement it. In `Maker`:
  - Replace the Tabs with `StepHeader`.
  - Next is blocked while `huntStepProblems` is non-empty. The problems show as red text, and
    the hunt title uses `<Field required error>`.
  - The footer is `StepFooter`. Its last-step `actions` are the existing Save draft and
    Create map / Send for review / Duplicate buttons. Saved hunts (`meta.id`) pass
    `saveOnEveryStep`.
  - The map status text and problems list stay above the footer on the last step.
- [ ] **Step 4:** Rerun the test. Expected: PASS. Run brand `tsc`. Expected: 0.

### Task 7: Reward step: no reward, store item, upload new

**Files:**
- Create: `apps/brand/src/features/stores/use-create-item.ts`, which moves the create → sign →
  confirm / cancel sequence out of `new-asset-page.tsx`, so both use it.
- Create: `apps/brand/src/features/hunts/reward-item.ts`
- Test: `apps/brand/src/features/hunts/reward-item.test.ts`
- Modify: `apps/brand/src/features/stores/new-asset-page.tsx` (use the hook) and
  `hunt-maker.tsx` (`RewardTab`).

**Interfaces:**
- Produces:
  - `type RewardChoice = "none" | "store" | "upload"`.
  - `rewardItemCode(name: string): string`: uppercase A–Z and 0–9 only, at most 12
    characters. It falls back to "REWARD" when nothing is left.
  - `rewardItemInput({ name, mediaType, mediaUrl, thumbnail }, limit)`: the `fan.item.create`
    input, with `price 0`, `priceUSD 0`, `royaltyPercent 0`, `mintNow 0`, `access "public"`,
    the given `limit`, and `code = rewardItemCode(name)`.
  - `useCreateItem(): { create(input): Promise<number | null>; step: "idle"|"creating"|"signing"|"confirming" }`.
    It returns the new asset id, or null when the user declined or the chain failed. The cancel
    call has already run by then. If `createItem` does not return the id, it is read from its
    result or the `confirm` result (check the router at implementation time and record the
    source).

- [ ] **Step 1: Write the failing tests:**
  - `rewardItemCode("Silver Key Hunt reward") === "SILVERKEYHUN"`;
  - `rewardItemCode("🎉") === "REWARD"`;
  - `rewardItemInput(...)` has `price:0`, `mintNow:0`, `access:"public"`, and the limit it was
    given.
- [ ] **Step 2:** Run the test. Expected: FAIL.
- [ ] **Step 3:** Implement it. `RewardTab` becomes a radio group of the three choices.
  - **No reward** sets `reward:null`.
  - **An item from your store** shows the existing item select and the claim limit.
  - **Upload new** shows:
    - the four media kinds (the same `KINDS` endpoints as the Store page: image, video, music
      shown as "Audio", 3D);
    - the uploader;
    - a cover picture, only when the kind is not an image;
    - a name, defaulting to "<hunt title> reward";
    - how many fans can claim it;
    - a **Create reward item** button. On success it sets `reward:{assetId,limit}` and
      switches the choice to "store". On failure no reward is set.
  - The choice starts as "store" when the draft has a reward, otherwise "none".
- [ ] **Step 4:** Rerun the test. Expected: PASS. Run brand `tsc`. Expected: 0. The Store page
  still creates an item: check it in the browser in Task 8.

### Task 8: Check everything

- [ ] **Step 1:** Run `pnpm turbo run typecheck lint test --continue`. Expected: every task
  succeeds and there are 0 lint errors.
- [ ] **Step 2:** Walk it in the browser (Browser MCP, local brand app, Fyron Alias):
  - new pin: Next on Details with no title turns the title red and stays; filled in, it moves
    on; the last step shows Create pin; a pin is created;
  - edit pin: Save changes on step 1;
  - new hotspot to the last step;
  - a hunt from Map to Reward: Next is blocked without a start; Any order is saved and
    reloaded; No reward saves; Upload new creates an image item and picks it;
  - the Store page's New item still works;
  - the required / optional look on a full-page form (Events).
- [ ] **Step 3:** Update `docs/hunts/README.md` (spot order, reward choices). Note the step
  panels where the pins docs describe the card.
- [ ] **Step 4:** Clean up test data made in the local database, and report to the owner.
