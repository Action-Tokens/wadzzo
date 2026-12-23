import { Keypair } from "@stellar/stellar-sdk";
import { beforeAll, describe, expect, it } from "vitest";
import type { z } from "zod";

import {
  EDIT_HOTSPOT_STEP_FIELDS,
  EDIT_PIN_STEP_FIELDS,
  HOTSPOT_STEP_FIELDS,
  NOT_ON_A_STEP,
  PIN_STEP_FIELDS,
  type StepFields,
} from "./step-fields";

// The pin form's schema file reads the app's public settings when it loads.
process.env.NEXT_PUBLIC_ASSET_CODE ??= "TEST";
process.env.NEXT_PUBLIC_ASSET_ISSUER ??= Keypair.random().publicKey();
process.env.NEXT_PUBLIC_STELLAR_NETWORK ??= "testnet";

type Form = { name: string; schema: z.ZodType; steps: StepFields; hidden: readonly string[] };
let forms: Form[] = [];

beforeAll(async () => {
  const { createPinFormSchema } = await import("~/components/pins/pin-form-parts");
  const { updateMapFormSchema } = await import("@wadzzo/schemas/pin-edit");
  const { createHotspotFormSchema, updateHotspotFormSchema } =
    await import("@wadzzo/schemas/hotspot");
  forms = [
    {
      name: "new pin",
      schema: createPinFormSchema,
      steps: PIN_STEP_FIELDS,
      hidden: NOT_ON_A_STEP.newPin,
    },
    {
      name: "edit pin",
      schema: updateMapFormSchema,
      steps: EDIT_PIN_STEP_FIELDS,
      hidden: NOT_ON_A_STEP.editPin,
    },
    {
      name: "new hotspot",
      schema: createHotspotFormSchema,
      steps: HOTSPOT_STEP_FIELDS,
      hidden: NOT_ON_A_STEP.newHotspot,
    },
    {
      name: "edit hotspot",
      schema: updateHotspotFormSchema,
      steps: EDIT_HOTSPOT_STEP_FIELDS,
      hidden: NOT_ON_A_STEP.editHotspot,
    },
  ];
});

/** The top-level field names of a zod object (or an object wrapped in a refinement/pipe). */
function fieldsOf(schema: z.ZodType): string[] {
  const s = schema as unknown as {
    shape?: object;
    _zod: { def: { in?: { shape?: object }; schema?: { shape?: object } } };
  };
  const shape = s.shape ?? s._zod.def.in?.shape ?? s._zod.def.schema?.shape ?? {};
  return Object.keys(shape).sort();
}

const onSteps = (f: Form) => Object.values(f.steps).flat();

describe("the steps of the pin and hotspot panels", () => {
  it("place every box of each form on a step, or say why it has none", () => {
    for (const f of forms)
      expect([...onSteps(f), ...f.hidden].sort(), f.name).toEqual(fieldsOf(f.schema));
  });

  it("check every field that can be wrong on some step", () => {
    for (const f of forms) {
      const r = f.schema.safeParse({});
      const wrong = r.success ? [] : [...new Set(r.error.issues.map((i) => String(i.path[0])))];
      // pinId is the pin being edited: always there.
      const missed = wrong.filter((p) => p !== "pinId" && !onSteps(f).includes(p));
      expect(missed, f.name).toEqual([]);
    }
  });
});
