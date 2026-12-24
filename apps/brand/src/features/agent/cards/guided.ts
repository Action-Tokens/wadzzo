import type { CardField } from "@wadzzo/agent-contract";

import { choiceLabel } from "./action-fields";

/**
 * The chat's questions for a portal change (docs/assistant, "Guided questions"): one per card
 * box, in plain words, with what is allowed and a check of each answer.
 */

const lower = (label: string) => label.toLowerCase();
const isEmpty = (v: unknown) =>
  v === undefined ||
  v === null ||
  (typeof v === "string" && !v.trim()) ||
  (Array.isArray(v) && !v.length);

/** Boxes the chat still asks: empty, or filled with something that breaks the box's rules. */
export function guidedQuestions(fields: CardField[], input: Record<string, unknown>): CardField[] {
  return fields.filter((f) => {
    if (f.kind === "summary") return false;
    const v = input[f.key];
    if (isEmpty(v)) return true;
    if (f.kind === "choice") return !f.options?.includes(String(v));
    // The portal takes a real number or yes/no, not text that looks like one.
    if (f.kind === "number" && typeof v !== "number") return true;
    if (f.kind === "switch") return typeof v !== "boolean";
    if (typeof v === "string" || typeof v === "number")
      return "problem" in readAnswer(f, String(v));
    return false;
  });
}

export function questionText(f: CardField): string {
  const label = lower(f.label);
  switch (f.kind) {
    case "picture":
    case "media":
      return `Upload the ${label}`;
    case "medias":
      return "Add pictures, videos or music?";
    case "choice":
      return `Pick the ${label}`;
    case "switch":
      return `${f.label}?`;
    default:
      return f.required ? `What's the ${label}?` : `Any ${label}?`;
  }
}

function lengthHint(f: CardField): string | null {
  const { minLength: min, maxLength: max } = f;
  if (min && max) return `${min}–${max} characters`;
  if (max) return `up to ${max} characters`;
  if (min) return `at least ${min} characters`;
  return null;
}

function numberHint(f: CardField): string {
  const kind = f.integer ? "a whole number" : "a number";
  const { min, max } = f;
  if (min !== undefined && f.minExclusive)
    return max !== undefined ? `${kind} above ${min}, up to ${max}` : `${kind} above ${min}`;
  if (min !== undefined && max !== undefined) return `${kind} from ${min} to ${max}`;
  if (min !== undefined) return f.integer ? `${kind}, ${min} or more` : `${min} or more`;
  if (max !== undefined) return f.integer ? `${kind}, up to ${max}` : `up to ${max}`;
  return kind;
}

/** The help line under a question: required or not, and what is allowed. */
export function hintText(f: CardField): string {
  const kind =
    f.kind === "text" || f.kind === "textarea"
      ? lengthHint(f)
      : f.kind === "number"
        ? numberHint(f)
        : f.kind === "picture"
          ? "PNG, JPG, WEBP or GIF"
          : f.kind === "datetime"
            ? "a date and time"
            : f.kind === "color"
              ? "a colour"
              : null;
  return [f.required ? "Required" : "Optional", kind].filter(Boolean).join(" · ");
}

/** An answer typed in the chat: the value to save, or what's wrong with it. */
export function readAnswer(f: CardField, text: string): { value: unknown } | { problem: string } {
  const t = text.trim();
  if (!t) return f.required ? { problem: `${f.label} is needed.` } : { value: undefined };
  switch (f.kind) {
    case "number": {
      const n = Number(t);
      if (!Number.isFinite(n)) return { problem: "Please type a number." };
      if (f.integer && !Number.isInteger(n)) return { problem: "Please type a whole number." };
      if (f.min !== undefined && f.minExclusive && n <= f.min)
        return { problem: `It has to be more than ${f.min}.` };
      if (f.min !== undefined && n < f.min) return { problem: `That's less than ${f.min}.` };
      if (f.max !== undefined && n > f.max) return { problem: `That's more than ${f.max}.` };
      return { value: n };
    }
    case "datetime": {
      const d = new Date(t);
      return Number.isNaN(d.getTime())
        ? { problem: "Please pick a date and time." }
        : { value: d.toISOString() };
    }
    case "color":
      return /^#[0-9a-f]{6}$/i.test(t) ? { value: t } : { problem: "Please pick a colour." };
    case "text":
    case "textarea": {
      const n = [...t].length;
      if (f.maxLength !== undefined && n > f.maxLength)
        return { problem: `That's ${n} characters: up to ${f.maxLength}, please.` };
      if (f.minLength !== undefined && n < f.minLength)
        return { problem: `At least ${f.minLength} characters, please.` };
      return { value: t };
    }
    default:
      return { value: t };
  }
}

/** An answer shown back in words (the chat's bubbles and the summary). */
export function answerText(f: CardField, value: unknown): string {
  if (isEmpty(value)) return "—";
  switch (f.kind) {
    case "switch":
      return value ? "Yes" : "No";
    case "choice":
      return choiceLabel(String(value));
    case "picture":
    case "media":
      return "Uploaded";
    case "medias": {
      const n = Array.isArray(value) ? value.length : 0;
      return `${n} ${n === 1 ? "file" : "files"}`;
    }
    case "datetime":
      return new Date(String(value)).toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      });
    default:
      return String(value);
  }
}

/** A change's starting values by box: its named values, or its one bare value as `value`. */
export function cardValues(input: unknown): Record<string, unknown> {
  return input && typeof input === "object" && !Array.isArray(input)
    ? (input as Record<string, unknown>)
    : { value: input };
}

/**
 * The input to send: empty answers left out, or null for a box that must be sent, or for one
 * the AI filled and the brand emptied (so the AI's value isn't used; the portal leaves it out
 * where null isn't allowed: `withEdits`).
 */
export function sendable(
  fields: CardField[],
  values: Record<string, unknown>,
  proposed: Record<string, unknown> = {},
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(values)) {
    if (v !== undefined) out[k] = v;
    else if (fields.find((f) => f.key === k)?.nullable || !isEmpty(proposed[k])) out[k] = null;
  }
  return out;
}

/**
 * What the wallet signs: the AI's values with the card's answers over them. A box the brand
 * emptied is left out, unless it must be sent (null: "no limit"). A change with one bare
 * value takes the card's answer.
 */
export function walletInput(
  fields: CardField[],
  proposed: unknown,
  sent: Record<string, unknown>,
): unknown {
  if (!proposed || typeof proposed !== "object" || Array.isArray(proposed))
    return "value" in sent && sent.value !== null ? sent.value : proposed;
  const out: Record<string, unknown> = { ...(proposed as Record<string, unknown>), ...sent };
  for (const [k, v] of Object.entries(sent))
    if (v === null && !fields.find((f) => f.key === k)?.nullable) delete out[k];
  return out;
}
