"use client";

import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  EyeOff,
  Gift,
  KeyRound,
  Loader2,
  Mail,
  MapPin,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { platformBranding } from "@wadzzo/platform/branding";
import { cn } from "@wadzzo/ui/lib/cn";

import { Ambient } from "./ambient";
import { Celebrate, CodeInput, FormError } from "./parts";
import { errorText, isPrivateRelay, type ExistingAccount, type VerifyResult } from "./types";

/**
 * ── Onboarding (v2) ────────────────────────────────────────────────────────
 *
 * Who sees what:
 *   Apple "Hide My Email" (new or existing account, app and web):
 *     email → code → (that email has an account? continue as it) → done
 *     Blocking: no skip, only sign out. A relay address can't be reached, so
 *     the account can't be used until a real email is confirmed.
 *   In the app, every account once (new or existing, any method): profile
 *     (photo + name, skippable; Skip still records the terms). Hide My Email
 *     accounts get it after the email part.
 *   Web without Hide My Email: nothing.
 *
 * No usernames: the name is free text, duplicates are fine (the user id is
 * the unique key).
 */

export type OnboardingSurface = "app" | "web";

export type OnboardingStep = Step;

/** What the server's `onboarding.state` says about the signed-in account. */
export interface OnboardingAccount {
  method: "google" | "email" | "apple" | "wallet";
  /** The sign-in email (a privaterelay.appleid.com one for Hide My Email). */
  email: string | null;
  name: string | null;
  image: string | null;
  /** Hide My Email without a confirmed real email: the blocking email step. */
  needsRealEmail: boolean;
  /** The app's photo + name step (every account once, never on the web). */
  profileStep: boolean;
}

export interface OnboardingController {
  sendCode(email: string): Promise<void>;
  verifyCode(email: string, code: string): Promise<VerifyResult>;
  continueAsExisting(): Promise<void>;
  saveProfile(input: { name: string | null; avatar: File | null }): Promise<void>;
  /** Records the terms and that onboarding is finished (or skipped). */
  finish(input: { skipped: boolean }): Promise<void>;
  signOut(): void;
}

type Step = "email" | "code" | "existing" | "profile" | "done";

/** The steps this account goes through, or none. */
export function onboardingSteps(a: OnboardingAccount): Step[] {
  const steps: Step[] = [];
  if (a.needsRealEmail) steps.push("email");
  if (a.profileStep) steps.push("profile");
  return steps.length ? [...steps, "done"] : [];
}

const LINKS = {
  terms: `${platformBranding.urls.fanApp}/terms`,
  privacy: `${platformBranding.urls.fanApp}/privacy`,
};

const maskRelay = (email: string | null) => {
  const [local = "", domain = ""] = (email ?? "").split("@");
  return `${local.slice(0, 4)}•••@${domain}`;
};

export function Onboarding({
  account,
  surface,
  controller,
  onDone,
  className,
}: {
  account: OnboardingAccount;
  surface: OnboardingSurface;
  controller: OnboardingController;
  onDone: () => void;
  /** Positioning; the real apps cover the page. */
  className?: string;
}) {
  const plan = onboardingSteps(account);
  const [step, setStep] = useState<Step>(plan[0] ?? "done");
  const [email, setEmail] = useState("");
  const [existing, setExisting] = useState<ExistingAccount | null>(null);
  const [joined, setJoined] = useState(false);
  const [name, setName] = useState(account.name ?? "");
  const [finishing, setFinishing] = useState(false);
  const [skipped, setSkipped] = useState(false);

  // Progress counts the big steps: email (incl. code) and profile.
  const big: Step[] = plan.filter((s) => s === "email" || s === "profile");
  const at = step === "code" || step === "existing" ? "email" : step;
  const index = step === "done" ? big.length : Math.max(0, big.indexOf(at));
  const finish = async (skipped: boolean) => {
    setFinishing(true);
    try {
      await controller.finish({ skipped });
      setSkipped(skipped);
      setStep("done");
    } finally {
      setFinishing(false);
    }
  };

  // Every way to the finish screen goes through `finish` (it records the terms).
  const afterEmail = async () => {
    if (plan.includes("profile")) setStep("profile");
    else await finish(false);
  };

  const blocking = step === "email" || step === "code" || step === "existing";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Welcome to ${platformBranding.name}`}
      className={cn(
        "wz-welcome bg-ar-bg @container flex flex-col overflow-hidden",
        className ?? "fixed inset-0 z-[80]",
      )}
    >
      <Ambient active={false} bloom={step === "done"} />
      {/* Calms the glow and words behind the text on a phone (the web card has its own surface). */}
      <div aria-hidden className="bg-ar-bg/80 absolute inset-0 @3xl:hidden" />

      <div
        className={cn(
          "relative z-10 flex min-h-0 flex-1 flex-col",
          // Wide (web): a centred card over the glow instead of the full page.
          "@3xl:border-ar-line/80 @3xl:bg-ar-bg/70 @3xl:m-auto @3xl:max-h-[calc(100%-3rem)] @3xl:w-[440px] @3xl:flex-none @3xl:rounded-[28px] @3xl:border @3xl:shadow-[0_40px_120px_-30px_hsl(var(--ar-green)/0.45)] @3xl:backdrop-blur-2xl",
        )}
      >
        {/* Top bar: back, progress, and the way out (sign out or skip). */}
        {step !== "done" && (
          <div className="flex items-center gap-3 px-5 pt-[max(1rem,env(safe-area-inset-top))] pb-2">
            <div className="w-16">
              {step === "code" && (
                <IconButton label="Change email" onClick={() => setStep("email")}>
                  <ArrowLeft className="h-4 w-4" />
                </IconButton>
              )}
            </div>
            <div className="flex flex-1 justify-center gap-1.5" aria-hidden>
              {big.length > 1 &&
                big.map((s, i) => (
                  <span
                    key={s}
                    className={cn(
                      "h-1.5 rounded-full transition-all duration-500",
                      i === index
                        ? "bg-ar-green w-6"
                        : i < index
                          ? "bg-ar-green/60 w-1.5"
                          : "bg-ar-line w-1.5",
                    )}
                  />
                ))}
            </div>
            <div className="flex w-16 justify-end">
              {blocking ? (
                <button
                  type="button"
                  onClick={() => controller.signOut()}
                  className="text-ar-faint hover:text-ar-text text-[13px] font-medium"
                >
                  Sign out
                </button>
              ) : (
                <button
                  type="button"
                  disabled={finishing}
                  onClick={() => void finish(true)}
                  className="text-ar-dim hover:text-ar-text text-[14px] font-semibold"
                >
                  Skip
                </button>
              )}
            </div>
          </div>
        )}

        <AnimatePresence mode="wait" initial={false}>
          <motion.section
            key={step}
            initial={{ opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -24 }}
            transition={{ type: "spring", damping: 30, stiffness: 320 }}
            className="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 pt-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
          >
            {step === "email" && (
              <EmailStep
                relay={account.email}
                initial={email}
                send={async (e) => {
                  await controller.sendCode(e);
                  setEmail(e);
                  setStep("code");
                }}
              />
            )}
            {step === "code" && (
              <CodeStep
                email={email}
                resend={() => controller.sendCode(email)}
                verify={async (code) => {
                  const r = await controller.verifyCode(email, code);
                  if (r.kind === "existing") {
                    setExisting(r.account);
                    setStep("existing");
                  } else await afterEmail();
                }}
              />
            )}
            {step === "existing" && existing && (
              <ExistingStep
                email={email}
                account={existing}
                join={async () => {
                  await controller.continueAsExisting();
                  setJoined(true);
                  // The joined account is already set up: straight to done.
                  await finish(false);
                }}
                different={() => setStep("email")}
              />
            )}
            {step === "profile" && (
              <ProfileStep
                name={name}
                setName={setName}
                image={account.image}
                firstStep={plan[0] === "profile"}
                save={async (avatar) => {
                  await controller.saveProfile({ name: name.trim() || null, avatar });
                  await finish(false);
                }}
              />
            )}
            {step === "done" && (
              <DoneStep
                name={(joined ? existing?.name : name.trim()) ?? null}
                items={[
                  ...(account.needsRealEmail ? [`Email confirmed · ${email}`] : []),
                  ...(joined ? ["Signed in to your existing account"] : []),
                  ...(plan.includes("profile") && !joined && !skipped ? ["Profile ready"] : []),
                  "You’re all set to collect",
                ]}
                surface={surface}
                onDone={onDone}
              />
            )}
          </motion.section>
        </AnimatePresence>
      </div>
    </div>
  );
}

/* ── Steps ───────────────────────────────────────────────────────────────── */

function EmailStep({
  relay,
  initial,
  send,
}: {
  relay: string | null;
  initial: string;
  send: (email: string) => Promise<void>;
}) {
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());

  const submit = async () => {
    const email = value.trim().toLowerCase();
    if (isPrivateRelay(email)) {
      setError("That’s another hidden Apple address. Use the email you read.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await send(email);
    } catch (e) {
      setError(errorText(e, "Couldn’t send the code. Try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Form onSubmit={submit}>
      <RelaySwap relay={relay} typed={valid ? value.trim() : ""} />
      <Heading title="Add your real email">
        You signed in with Hide My Email, so {platformBranding.name} can’t reach you. Add the email
        you actually use to keep going.
      </Heading>
      <ul className="space-y-3">
        <Reason icon={<Gift className="h-4 w-4" />}>Rewards you claim and their receipts</Reason>
        <Reason icon={<KeyRound className="h-4 w-4" />}>Getting back into your account</Reason>
        <Reason icon={<MapPin className="h-4 w-4" />}>
          Drops and events from brands you follow
        </Reason>
      </ul>
      <Spacer />
      <div className="space-y-3">
        <Field
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={value}
          onChange={setValue}
          autoFocus
        />
        <FormError message={error} />
        <Primary disabled={!valid} busy={busy}>
          Send code
        </Primary>
        <Legal />
      </div>
    </Form>
  );
}

function CodeStep({
  email,
  resend,
  verify,
}: {
  email: string;
  resend: () => Promise<void>;
  verify: (code: string) => Promise<void>;
}) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState(30);
  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const run = async (c: string) => {
    setBusy(true);
    setError(null);
    try {
      await verify(c);
    } catch (e) {
      setError(errorText(e, "That code didn’t work. Try again."));
      setCode("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-1 flex-col gap-6">
      <Badge icon={<Mail className="h-7 w-7" />} />
      <Heading title="Check your email">
        We sent a 6-digit code to <span className="text-ar-text font-semibold">{email}</span>.
      </Heading>
      <CodeInput
        value={code}
        onChange={setCode}
        onComplete={(c) => void run(c)}
        error={!!error}
        disabled={busy}
      />
      <FormError message={error} />
      <div className="text-ar-dim flex items-center justify-center gap-2 text-[14px]">
        {busy ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" /> Checking…
          </>
        ) : wait > 0 ? (
          <span>Resend code in 0:{String(wait).padStart(2, "0")}</span>
        ) : (
          <button
            type="button"
            className="text-ar-green font-semibold"
            onClick={() => {
              setWait(30);
              void resend().catch((e: unknown) => setError(errorText(e, "Couldn’t resend.")));
            }}
          >
            Resend code
          </button>
        )}
      </div>
      <Spacer />
      <p className="text-ar-faint text-center text-[13px]">
        Not there? Check spam, or go back to change the email.
      </p>
    </div>
  );
}

function ExistingStep({
  email,
  account,
  join,
  different,
}: {
  email: string;
  account: ExistingAccount;
  join: () => Promise<void>;
  different: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Form
      onSubmit={async () => {
        setBusy(true);
        setError(null);
        try {
          await join();
        } catch (e) {
          setError(errorText(e, "Couldn’t switch accounts. Try again."));
        } finally {
          setBusy(false);
        }
      }}
    >
      <Heading title="You already have an account">
        {email} is already on {platformBranding.name}. Continue with it and Sign in with Apple will
        open it from now on.
      </Heading>
      <div className="border-ar-line bg-ar-surface/70 flex items-center gap-4 rounded-2xl border p-4">
        <Avatar src={account.image ?? null} name={account.name} size={56} />
        <div className="min-w-0">
          <p className="text-ar-text truncate text-[17px] font-semibold">{account.name}</p>
          <p className="text-ar-dim truncate text-[13px]">{email}</p>
          <p className="text-ar-faint truncate font-mono text-[11px]">
            {account.wallet.slice(0, 6)}…{account.wallet.slice(-4)}
          </p>
        </div>
      </div>
      <Spacer />
      <div className="space-y-3">
        <FormError message={error} />
        <Primary busy={busy}>Continue as {account.name}</Primary>
        <button
          type="button"
          onClick={different}
          className="text-ar-dim hover:text-ar-text h-12 w-full text-[15px] font-semibold"
        >
          Use a different email
        </button>
      </div>
    </Form>
  );
}

function ProfileStep({
  name,
  setName,
  image,
  firstStep,
  save,
}: {
  name: string;
  setName: (v: string) => void;
  image: string | null;
  firstStep: boolean;
  save: (avatar: File | null) => Promise<void>;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const [avatar, setAvatar] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(image);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <Form
      onSubmit={async () => {
        setBusy(true);
        setError(null);
        try {
          await save(avatar);
        } catch (e) {
          setError(errorText(e, "Couldn’t save. Try again."));
        } finally {
          setBusy(false);
        }
      }}
    >
      <Heading title={`Welcome to ${platformBranding.name}`}>
        Add a photo and the name people see on your collection. You can change both any time.
      </Heading>
      <button
        type="button"
        onClick={() => picker.current?.click()}
        className="relative mx-auto my-2 block"
        aria-label="Choose a photo"
      >
        <Avatar src={preview} name={name} size={112} />
        <span className="bg-ar-green text-ar-green-ink border-ar-bg absolute right-0 bottom-0 flex h-9 w-9 items-center justify-center rounded-full border-4">
          <Camera className="h-4 w-4" />
        </span>
      </button>
      <input
        ref={picker}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0] ?? null;
          setAvatar(f);
          if (f) setPreview(URL.createObjectURL(f));
        }}
      />
      <label className="block space-y-2">
        <span className="text-ar-dim text-[13px] font-medium">Your name</span>
        <Field
          autoComplete="name"
          placeholder="What should we call you?"
          value={name}
          onChange={setName}
          maxLength={60}
        />
      </label>
      <Spacer />
      <div className="space-y-3">
        <FormError message={error} />
        <Primary busy={busy}>Continue</Primary>
        {firstStep && <Legal />}
      </div>
    </Form>
  );
}

function DoneStep({
  name,
  items,
  surface,
  onDone,
}: {
  name: string | null;
  /** What they just finished, ticked off one by one. */
  items: string[];
  surface: OnboardingSurface;
  onDone: () => void;
}) {
  const reduced = useReducedMotion();
  // The sequence: ring draws (0–0.8s), check strokes in, ripples + burst,
  // title, then each item ticks, then the button.
  const t = (s: number) => (reduced ? 0 : s);
  const [burst, setBurst] = useState(false);
  useEffect(() => {
    if (reduced) return;
    const id = setTimeout(() => setBurst(true), 1000);
    return () => clearTimeout(id);
  }, [reduced]);
  const itemsAt = 1.5;
  const buttonAt = itemsAt + items.length * 0.22 + 0.2;

  return (
    <div className="relative flex flex-1 flex-col items-center justify-center gap-7 py-8 text-center">
      {/* The seal: a ring that closes, a filled disc, a check drawn in. */}
      <div className="relative h-32 w-32">
        {burst && <Celebrate />}
        {!reduced &&
          [0, 1, 2].map((i) => (
            <motion.span
              key={i}
              aria-hidden
              className="border-ar-green absolute inset-0 rounded-full border-2"
              initial={{ scale: 1, opacity: 0 }}
              animate={{ scale: [1, 2.1], opacity: [0.55, 0] }}
              transition={{ delay: 0.95 + i * 0.28, duration: 1.4, ease: "easeOut" }}
            />
          ))}
        <motion.span
          aria-hidden
          className="absolute inset-0 rounded-full"
          initial={{ boxShadow: "0 0 0px hsl(var(--ar-green) / 0)" }}
          animate={{
            boxShadow: reduced
              ? "0 0 60px hsl(var(--ar-green) / 0.5)"
              : [
                  "0 0 0px hsl(var(--ar-green) / 0)",
                  "0 0 110px hsl(var(--ar-green) / 0.85)",
                  "0 0 60px hsl(var(--ar-green) / 0.5)",
                ],
          }}
          transition={{ delay: t(0.85), duration: t(1.2) }}
        />
        <svg viewBox="0 0 128 128" className="relative h-full w-full -rotate-90">
          <circle cx="64" cy="64" r="58" fill="none" strokeWidth="6" className="stroke-ar-line" />
          <motion.circle
            cx="64"
            cy="64"
            r="58"
            fill="none"
            strokeWidth="6"
            strokeLinecap="round"
            className="stroke-ar-green"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: t(0.8), ease: [0.65, 0, 0.35, 1] }}
          />
          <motion.circle
            cx="64"
            cy="64"
            r="50"
            className="fill-ar-green"
            style={{ transformOrigin: "64px 64px" }}
            initial={{ scale: 0 }}
            animate={{ scale: 1 }}
            transition={{ delay: t(0.75), type: "spring", damping: 11, stiffness: 220 }}
          />
          <motion.path
            d="M40 66 L57 82 L89 48"
            fill="none"
            strokeWidth="9"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="stroke-ar-green-ink"
            transform="rotate(90 64 64)"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ delay: t(0.95), duration: t(0.35), ease: "easeOut" }}
          />
        </svg>
      </div>

      <motion.div
        className="space-y-2"
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: t(1.15), type: "spring", damping: 20, stiffness: 200 }}
      >
        <h2 className="font-hud text-ar-text text-[32px] leading-tight font-bold">
          {name ? `You’re in, ${name.split(" ")[0]}!` : "You’re in!"}
        </h2>
        <p className="text-ar-dim text-[15px]">Welcome to {platformBranding.name}.</p>
      </motion.div>

      <ul className="w-full max-w-[340px] space-y-2.5 text-left">
        {items.map((item, i) => (
          <motion.li
            key={item}
            className="border-ar-line/70 bg-ar-surface/60 flex items-center gap-3 rounded-2xl border px-4 py-3"
            initial={{ opacity: 0, x: -16 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{
              delay: t(itemsAt + i * 0.22),
              type: "spring",
              damping: 22,
              stiffness: 260,
            }}
          >
            <motion.span
              className="bg-ar-green text-ar-green-ink flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
              initial={{ scale: 0 }}
              animate={{ scale: [0, 1.3, 1] }}
              transition={{ delay: t(itemsAt + i * 0.22 + 0.12), duration: t(0.35) }}
            >
              <Check className="h-3.5 w-3.5" strokeWidth={3.5} />
            </motion.span>
            <span className="text-ar-text min-w-0 truncate text-[14px] font-medium">{item}</span>
          </motion.li>
        ))}
      </ul>

      <motion.div
        className="w-full max-w-[340px]"
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: t(buttonAt), type: "spring", damping: 20, stiffness: 220 }}
      >
        <button
          type="button"
          onClick={onDone}
          className="bg-ar-green text-ar-green-ink group relative flex h-13 w-full items-center justify-center gap-2 overflow-hidden rounded-2xl text-[16px] font-bold shadow-[0_10px_40px_-10px_hsl(var(--ar-green)/0.8)]"
        >
          {/* One light sweep across the button when it arrives. */}
          {!reduced && (
            <motion.span
              aria-hidden
              className="absolute inset-y-0 w-1/3 -skew-x-12 bg-white/35"
              initial={{ left: "-40%" }}
              animate={{ left: "140%" }}
              transition={{ delay: buttonAt + 0.3, duration: 0.8, ease: "easeInOut" }}
            />
          )}
          <span className="relative flex items-center gap-2">
            {surface === "app" ? "Start exploring" : "Continue"}
            <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
          </span>
        </button>
      </motion.div>
    </div>
  );
}

/* ── Pieces ──────────────────────────────────────────────────────────────── */

/** The hidden Apple address turning into the real one as it's typed. */
function RelaySwap({ relay, typed }: { relay: string | null; typed: string }) {
  return (
    <div className="border-ar-line bg-ar-surface/60 relative space-y-2 rounded-2xl border p-4">
      <div className="text-ar-faint flex items-center gap-2 text-[13px]">
        <EyeOff className="h-4 w-4 shrink-0" />
        <span className="truncate line-through decoration-1">{maskRelay(relay)}</span>
      </div>
      <div className="flex items-center gap-2 text-[15px]">
        <Mail className="text-ar-green h-4 w-4 shrink-0" />
        <span className={cn("truncate font-semibold", typed ? "text-ar-text" : "text-ar-faint")}>
          {typed || "your real email"}
        </span>
        {typed && <Check className="text-ar-green ml-auto h-4 w-4 shrink-0" />}
      </div>
    </div>
  );
}

function Heading({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-2">
      <h2 className="font-hud text-ar-text text-[28px] leading-[1.1] font-bold">{title}</h2>
      <p className="text-ar-dim text-[15px] leading-6">{children}</p>
    </div>
  );
}

function Reason({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <li className="text-ar-text flex items-center gap-3 text-[14px]">
      <span className="bg-ar-green/15 text-ar-green flex h-8 w-8 shrink-0 items-center justify-center rounded-full">
        {icon}
      </span>
      {children}
    </li>
  );
}

function Badge({ icon }: { icon: ReactNode }) {
  return (
    <div className="bg-ar-green/15 text-ar-green flex h-16 w-16 items-center justify-center rounded-2xl shadow-[0_0_40px_hsl(var(--ar-green)/0.25)]">
      {icon}
    </div>
  );
}

function Avatar({ src, name, size }: { src: string | null; name: string; size: number }) {
  const initial = name.trim()[0]?.toUpperCase() ?? "";
  return (
    <span
      className="bg-ar-surface-2 border-ar-line text-ar-dim flex shrink-0 items-center justify-center overflow-hidden rounded-full border font-semibold"
      style={{ width: size, height: size, fontSize: size * 0.38 }}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element -- user upload / S3 URL
        <img src={src} alt="" className="h-full w-full object-cover" />
      ) : initial ? (
        initial
      ) : (
        <Camera style={{ width: size * 0.3, height: size * 0.3 }} />
      )}
    </span>
  );
}

function Form({ onSubmit, children }: { onSubmit: () => Promise<void>; children: ReactNode }) {
  return (
    <form
      noValidate
      className="flex flex-1 flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        void onSubmit();
      }}
    >
      {children}
    </form>
  );
}

/** Pushes the actions to the bottom on a phone; nothing in the web card. */
function Spacer() {
  return <div className="min-h-2 flex-1 @3xl:hidden" />;
}

function Field({
  value,
  onChange,
  ...rest
}: Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange" | "value"> & {
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <input
      {...rest}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="text-ar-text placeholder:text-ar-faint border-ar-line focus:border-ar-green/70 h-13 w-full rounded-2xl border bg-white/[0.04] px-4 py-0 text-base leading-normal outline-hidden transition-[border-color,box-shadow] focus:shadow-[0_0_0_4px_hsl(var(--ar-green)/0.12)]"
    />
  );
}

function Primary({
  children,
  disabled,
  busy,
}: {
  children: ReactNode;
  disabled?: boolean;
  busy?: boolean;
}) {
  return (
    <button
      type="submit"
      disabled={(disabled ?? false) || busy}
      className="bg-ar-green text-ar-green-ink flex h-13 w-full items-center justify-center gap-2 rounded-2xl text-[16px] font-bold transition-opacity disabled:opacity-40"
    >
      {busy && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

function IconButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="border-ar-line text-ar-text flex h-9 w-9 items-center justify-center rounded-full border"
    >
      {children}
    </button>
  );
}

function Legal() {
  return (
    <p className="text-ar-faint text-center text-[12px] leading-5">
      By continuing you agree to the{" "}
      <a href={LINKS.terms} target="_blank" rel="noreferrer" className="underline">
        Terms
      </a>{" "}
      and{" "}
      <a href={LINKS.privacy} target="_blank" rel="noreferrer" className="underline">
        Privacy Policy
      </a>
      .
    </p>
  );
}
