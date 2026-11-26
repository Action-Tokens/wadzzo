import * as Haptics from "expo-haptics";
import { Image } from "expo-image";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  EyeOff,
  Gift,
  KeyRound,
  Mail,
  MapPin,
} from "lucide-react-native";
import { useEffect, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeInLeft,
  FadeInRight,
  FadeOutLeft,
  ZoomIn,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Circle, Path } from "react-native-svg";

import { Text } from "~/components/ui/Text";
import type { LocalFile } from "~/lib/api/upload";
import { useFeedbackSettings } from "~/lib/ar/feedback";
import { pickFromLibrary } from "~/lib/media";
import { resolveFont } from "~/theme/fonts";
import { useColors } from "~/theme/theme";

import { Ambient } from "./ambient";
import { BRAND, LEGAL } from "./brand";
import { Celebrate } from "./Celebrate";
import { CodeInput } from "./CodeInput";
import { errorText, isPrivateRelay, type ExistingAccount, type VerifyResult } from "./types";

/**
 * ── Onboarding (mobile) ────────────────────────────────────────────────────
 *
 * Same flow and look as the web (`packages/welcome/src/Onboarding.tsx`):
 *   Hide My Email: email → code → (that email has an account? continue as
 *     it) → … Blocking: no skip until a real email is confirmed.
 *   Every account once: photo + name, with Skip. Skipping counts as done.
 *   Then the finish screen.
 * The server decides which steps (`GET /me/onboarding`).
 */

/** `GET /me/onboarding` → `account`. */
export interface OnboardingAccount {
  method: "google" | "email" | "apple" | "wallet";
  email: string | null;
  name: string | null;
  image: string | null;
  needsRealEmail: boolean;
  profileStep: boolean;
}

export interface OnboardingController {
  sendCode(email: string): Promise<void>;
  verifyCode(email: string, code: string): Promise<VerifyResult>;
  continueAsExisting(): Promise<void>;
  saveProfile(input: { name: string | null; avatar: LocalFile | null }): Promise<void>;
  /** Finished or skipped: records the terms; the window never opens again. */
  finish(input: { skipped: boolean }): Promise<void>;
  signOut(): void;
}

type Step = "email" | "code" | "existing" | "profile" | "done";

export function onboardingSteps(a: OnboardingAccount): Step[] {
  const steps: Step[] = [];
  if (a.needsRealEmail) steps.push("email");
  if (a.profileStep) steps.push("profile");
  return steps.length ? [...steps, "done"] : [];
}

const BODY = resolveFont("body", 400);

const maskRelay = (email: string | null) => {
  const [local = "", domain = ""] = (email ?? "").split("@");
  return `${local.slice(0, 4)}•••@${domain}`;
};

export function Onboarding({
  account,
  controller,
  onDone,
}: {
  account: OnboardingAccount;
  controller: OnboardingController;
  onDone: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { c, theme } = useColors();
  const plan = onboardingSteps(account);
  const [step, setStep] = useState<Step>(plan[0] ?? "done");
  const [email, setEmail] = useState("");
  const [existing, setExisting] = useState<ExistingAccount | null>(null);
  const [joined, setJoined] = useState(false);
  const [name, setName] = useState(account.name ?? "");
  const [finishing, setFinishing] = useState(false);
  const [skipped, setSkipped] = useState(false);
  // Skip has no form of its own to show a failure in (e.g. no signal).
  const [skipError, setSkipError] = useState<string | null>(null);

  const big: Step[] = plan.filter((s) => s === "email" || s === "profile");
  const at = step === "code" || step === "existing" ? "email" : step;
  const index = step === "done" ? big.length : Math.max(0, big.indexOf(at));
  const blocking = step === "email" || step === "code" || step === "existing";

  const finish = async (skip: boolean) => {
    setFinishing(true);
    setSkipError(null);
    try {
      await controller.finish({ skipped: skip });
      setSkipped(skip);
      setStep("done");
    } catch (e) {
      // Nothing was saved, so the window stays; say why instead of looking stuck.
      if (!skip) throw e;
      setSkipError(errorText(e, "Couldn’t skip right now. Check your connection and try again."));
    } finally {
      setFinishing(false);
    }
  };
  // Every way to the finish screen goes through `finish` (it records the terms).
  const afterEmail = async () => {
    if (plan.includes("profile")) setStep("profile");
    else await finish(false);
  };

  return (
    <View style={[StyleSheet.absoluteFill, { zIndex: 80, backgroundColor: c("ar-bg") }]}>
      <Ambient active={false} bloom={step === "done"} />
      {/* Calms the glow and words behind the text, lightly, so the
          background still shows. */}
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: c("ar-bg", theme === "dark" ? 0.25 : 0.2) },
        ]}
      />

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {step !== "done" && (
          <View
            style={{ paddingTop: insets.top + 8 }}
            className="flex-row items-center gap-3 px-5 pb-2"
          >
            <View style={{ width: 64 }}>
              {step === "code" && (
                <Pressable
                  onPress={() => setStep("email")}
                  accessibilityRole="button"
                  accessibilityLabel="Change email"
                  hitSlop={8}
                  className="h-9 w-9 items-center justify-center rounded-full border"
                  style={{ borderColor: c("ar-line") }}
                >
                  <ArrowLeft size={16} color={c("ar-text")} />
                </Pressable>
              )}
            </View>
            <View className="flex-1 flex-row justify-center gap-1.5">
              {big.length > 1 &&
                big.map((s, i) => (
                  <View
                    key={s}
                    style={{
                      height: 6,
                      width: i === index ? 24 : 6,
                      borderRadius: 3,
                      backgroundColor:
                        i === index
                          ? c("ar-green")
                          : i < index
                            ? c("ar-green", 0.6)
                            : c("ar-line"),
                    }}
                  />
                ))}
            </View>
            <View style={{ width: 64, alignItems: "flex-end" }}>
              {blocking ? (
                <Pressable onPress={() => controller.signOut()} hitSlop={8}>
                  <Text className="text-[13px] font-medium text-ar-faint">Sign out</Text>
                </Pressable>
              ) : (
                <Pressable
                  onPress={() => void finish(true)}
                  disabled={finishing}
                  hitSlop={8}
                  accessibilityRole="button"
                >
                  <Text className="text-[15px] font-semibold text-ar-dim">Skip</Text>
                </Pressable>
              )}
            </View>
          </View>
        )}

        <Animated.View
          key={step}
          entering={FadeInRight.duration(260)}
          exiting={FadeOutLeft.duration(180)}
          style={{ flex: 1 }}
        >
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{
              flexGrow: 1,
              paddingHorizontal: 24,
              paddingTop: 12,
              paddingBottom: Math.max(insets.bottom, 16) + 8,
            }}
          >
            {skipError && step !== "done" && (
              <View className="mb-4">
                <FormError message={skipError} />
              </View>
            )}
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
                onDone={onDone}
              />
            )}
          </ScrollView>
        </Animated.View>
      </KeyboardAvoidingView>
    </View>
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
    if (!valid || busy) return;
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
    <View className="flex-1 gap-6">
      <RelaySwap relay={relay} typed={valid ? value.trim() : ""} />
      <Heading title="Add your real email">
        You signed in with Hide My Email, so {BRAND.name} can’t reach you. Add the email you
        actually use to keep going.
      </Heading>
      <View className="gap-3">
        <Reason icon={Gift}>Rewards you claim and their receipts</Reason>
        <Reason icon={KeyRound}>Getting back into your account</Reason>
        <Reason icon={MapPin}>Drops and events from brands you follow</Reason>
      </View>
      <View className="min-h-2 flex-1" />
      <View className="gap-3">
        <Field
          value={value}
          onChangeText={setValue}
          placeholder="you@example.com"
          keyboardType="email-address"
          autoCapitalize="none"
          autoComplete="email"
          textContentType="emailAddress"
          returnKeyType="send"
          onSubmitEditing={() => void submit()}
        />
        <FormError message={error} />
        <Primary onPress={() => void submit()} disabled={!valid} busy={busy}>
          Send code
        </Primary>
        <Legal />
      </View>
    </View>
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
  const { c } = useColors();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wait, setWait] = useState(30);
  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const run = async (value: string) => {
    setBusy(true);
    setError(null);
    try {
      await verify(value);
    } catch (e) {
      setError(errorText(e, "That code didn’t work. Try again."));
      setCode("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <View className="flex-1 gap-6">
      <Badge>
        <Mail size={28} color={c("ar-green")} />
      </Badge>
      <Heading title="Check your email">
        We sent a 6-digit code to <Text className="font-semibold text-ar-text">{email}</Text>.
      </Heading>
      <CodeInput
        value={code}
        onChange={setCode}
        onComplete={(v) => void run(v)}
        error={!!error}
        disabled={busy}
      />
      <FormError message={error} />
      <View className="flex-row items-center justify-center gap-2">
        {busy ? (
          <>
            <ActivityIndicator size="small" color={c("ar-text-dim")} />
            <Text className="text-[14px] text-ar-dim">Checking…</Text>
          </>
        ) : wait > 0 ? (
          <Text className="text-[14px] text-ar-dim">
            Resend code in 0:{String(wait).padStart(2, "0")}
          </Text>
        ) : (
          <Pressable
            hitSlop={8}
            onPress={() => {
              setWait(30);
              void resend().catch((e: unknown) => setError(errorText(e, "Couldn’t resend.")));
            }}
          >
            <Text className="text-[14px] font-semibold text-ar-green">Resend code</Text>
          </Pressable>
        )}
      </View>
      <View className="flex-1" />
      <Text className="text-center text-[13px] text-ar-faint">
        Not there? Check spam, or go back to change the email.
      </Text>
    </View>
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
  const { c } = useColors();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <View className="flex-1 gap-6">
      <Heading title="You already have an account">
        {email} is already on {BRAND.name}. Continue with it and Sign in with Apple will open it
        from now on.
      </Heading>
      <View
        className="flex-row items-center gap-4 rounded-2xl border p-4"
        style={{ borderColor: c("ar-line"), backgroundColor: c("ar-surface", 0.7) }}
      >
        <Avatar uri={account.image ?? null} name={account.name} size={56} />
        <View className="min-w-0 flex-1">
          <Text numberOfLines={1} className="text-[17px] font-semibold text-ar-text">
            {account.name}
          </Text>
          <Text numberOfLines={1} className="text-[13px] text-ar-dim">
            {email}
          </Text>
          <Text numberOfLines={1} className="font-mono text-[11px] text-ar-faint">
            {account.wallet.slice(0, 6)}…{account.wallet.slice(-4)}
          </Text>
        </View>
      </View>
      <View className="flex-1" />
      <View className="gap-1">
        <FormError message={error} />
        <Primary
          busy={busy}
          onPress={async () => {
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
          Continue as {account.name}
        </Primary>
        <Pressable onPress={different} className="h-12 items-center justify-center">
          <Text className="text-[15px] font-semibold text-ar-dim">Use a different email</Text>
        </Pressable>
      </View>
    </View>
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
  save: (avatar: LocalFile | null) => Promise<void>;
}) {
  const { c } = useColors();
  const [avatar, setAvatar] = useState<LocalFile | null>(null);
  // From the tap until the photo is back: iOS's crop picker takes a moment to open.
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <View className="flex-1 gap-6">
      <Heading title={`Welcome to ${BRAND.name}`}>
        Add a photo and the name people see on your collection. You can change both any time.
      </Heading>
      <Pressable
        onPress={async () => {
          // Square crop so people can move and zoom the photo. On iOS this uses
          // the system crop (UIImagePickerController), which opens a little
          // slower than the plain picker: chosen over adding a native module.
          if (picking) return;
          setPicking(true);
          try {
            const picked = await pickFromLibrary({ square: true });
            if (picked?.[0]) setAvatar(picked[0]);
          } catch (e) {
            setError(errorText(e, "Couldn’t open your photos."));
          } finally {
            setPicking(false);
          }
        }}
        disabled={picking}
        accessibilityRole="button"
        accessibilityLabel="Choose a photo"
        accessibilityState={{ busy: picking }}
        className="self-center"
      >
        <Avatar uri={avatar?.uri ?? image} name={name} size={112} />
        {picking && (
          <Animated.View
            entering={FadeIn.duration(150)}
            className="absolute items-center justify-center rounded-full"
            style={{ inset: 0, backgroundColor: c("ar-bg", 0.6) }}
          >
            <ActivityIndicator size="large" color={c("ar-green")} />
          </Animated.View>
        )}
        <View
          className="absolute bottom-0 right-0 h-9 w-9 items-center justify-center rounded-full"
          style={{ backgroundColor: c("ar-green"), borderWidth: 4, borderColor: c("ar-bg") }}
        >
          <Camera size={16} color={c("ar-green-ink")} />
        </View>
      </Pressable>
      <View className="gap-2">
        <Text className="text-[13px] font-medium text-ar-dim">Your name</Text>
        <Field
          value={name}
          onChangeText={setName}
          placeholder="What should we call you?"
          autoComplete="name"
          textContentType="name"
          autoCapitalize="words"
          maxLength={60}
        />
      </View>
      <View className="min-h-2 flex-1" />
      <View className="gap-3">
        <FormError message={error} />
        <Primary
          busy={busy}
          disabled={picking}
          onPress={async () => {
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
          Continue
        </Primary>
        {firstStep && <Legal />}
      </View>
    </View>
  );
}

/* ── The finish ──────────────────────────────────────────────────────────── */

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedPath = Animated.createAnimatedComponent(Path);
const RING = 2 * Math.PI * 58;
const CHECK = 80; // a little over the check's path length

/**
 * A ring closes, the disc pops, the check draws in, ripples and confetti go
 * out, then the title, a checklist of what they just did, and the button.
 * Complete at once with Reduce Motion on.
 */
function DoneStep({
  name,
  items,
  onDone,
}: {
  name: string | null;
  items: string[];
  onDone: () => void;
}) {
  const { c } = useColors();
  const reduced = useReducedMotion();
  const { haptics } = useFeedbackSettings();
  const t = (ms: number) => (reduced ? 0 : ms);
  const [burst, setBurst] = useState(false);

  const ring = useSharedValue(reduced ? 1 : 0);
  const disc = useSharedValue(reduced ? 1 : 0);
  const check = useSharedValue(reduced ? 1 : 0);

  useEffect(() => {
    if (reduced) return;
    ring.value = withTiming(1, { duration: 800, easing: Easing.bezier(0.65, 0, 0.35, 1) });
    disc.value = withDelay(
      750,
      withSequence(withTiming(1.12, { duration: 220 }), withTiming(1, { duration: 160 })),
    );
    check.value = withDelay(950, withTiming(1, { duration: 350, easing: Easing.out(Easing.cubic) }));
    const id = setTimeout(() => {
      setBurst(true);
      if (haptics) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    }, 1000);
    return () => clearTimeout(id);
  }, [reduced, ring, disc, check, haptics]);

  const ringProps = useAnimatedProps(() => ({ strokeDashoffset: RING * (1 - ring.value) }));
  const checkProps = useAnimatedProps(() => ({ strokeDashoffset: CHECK * (1 - check.value) }));
  const discStyle = useAnimatedStyle(() => ({
    transform: [{ scale: disc.value }],
    opacity: disc.value > 0 ? 1 : 0,
  }));

  const itemsAt = 1500;
  const buttonAt = itemsAt + items.length * 220 + 200;

  return (
    <View className="flex-1 items-center justify-center gap-7 py-8">
      <View style={{ width: 128, height: 128 }}>
        {burst && <Celebrate />}
        {!reduced && [0, 1, 2].map((i) => <Ripple key={i} delay={950 + i * 280} />)}
        <Svg width={128} height={128} style={StyleSheet.absoluteFill}>
          <Circle cx={64} cy={64} r={58} stroke={c("ar-line")} strokeWidth={6} fill="none" />
          <AnimatedCircle
            cx={64}
            cy={64}
            r={58}
            stroke={c("ar-green")}
            strokeWidth={6}
            strokeLinecap="round"
            fill="none"
            strokeDasharray={RING}
            animatedProps={ringProps}
            transform="rotate(-90 64 64)"
          />
        </Svg>
        <Animated.View
          style={[
            {
              position: "absolute",
              top: 14,
              left: 14,
              width: 100,
              height: 100,
              borderRadius: 50,
              backgroundColor: c("ar-green"),
              shadowColor: c("ar-green"),
              shadowOpacity: 0.8,
              shadowRadius: 40,
              shadowOffset: { width: 0, height: 0 },
            },
            discStyle,
          ]}
        />
        <Svg width={128} height={128} style={StyleSheet.absoluteFill}>
          <AnimatedPath
            d="M40 66 L57 82 L89 48"
            stroke={c("ar-green-ink")}
            strokeWidth={9}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
            strokeDasharray={CHECK}
            animatedProps={checkProps}
          />
        </Svg>
      </View>

      <Animated.View entering={FadeInDown.delay(t(1150)).springify()} className="items-center gap-2">
        <Text className="text-center font-hud text-[32px] font-bold leading-tight text-ar-text">
          {name ? `You’re in, ${name.split(" ")[0]}!` : "You’re in!"}
        </Text>
        <Text className="text-[15px] text-ar-dim">Welcome to {BRAND.name}.</Text>
      </Animated.View>

      <View className="w-full gap-2.5" style={{ maxWidth: 340 }}>
        {items.map((item, i) => (
          <Animated.View
            key={item}
            entering={FadeInLeft.delay(t(itemsAt + i * 220)).springify()}
            className="flex-row items-center gap-3 rounded-2xl border px-4 py-3"
            style={{ borderColor: c("ar-line", 0.7), backgroundColor: c("ar-surface", 0.6) }}
          >
            <Animated.View
              entering={ZoomIn.delay(t(itemsAt + i * 220 + 120)).springify()}
              className="h-6 w-6 items-center justify-center rounded-full"
              style={{ backgroundColor: c("ar-green") }}
            >
              <Check size={14} strokeWidth={3.5} color={c("ar-green-ink")} />
            </Animated.View>
            <Text numberOfLines={1} className="flex-1 text-[14px] font-medium text-ar-text">
              {item}
            </Text>
          </Animated.View>
        ))}
      </View>

      <Animated.View
        entering={FadeInDown.delay(t(buttonAt)).springify()}
        className="w-full"
        style={{ maxWidth: 340 }}
      >
        <Primary onPress={onDone} icon={<ArrowRight size={16} color={c("ar-green-ink")} />}>
          Start exploring
        </Primary>
      </Animated.View>
    </View>
  );
}

function Ripple({ delay }: { delay: number }) {
  const { c } = useColors();
  const v = useSharedValue(0);
  useEffect(() => {
    v.value = withDelay(delay, withTiming(1, { duration: 1400, easing: Easing.out(Easing.cubic) }));
  }, [delay, v]);
  const style = useAnimatedStyle(() => ({
    opacity: v.value === 0 ? 0 : 0.55 * (1 - v.value),
    transform: [{ scale: 1 + v.value * 1.1 }],
  }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        { borderRadius: 64, borderWidth: 2, borderColor: c("ar-green") },
        style,
      ]}
    />
  );
}

/* ── Pieces ──────────────────────────────────────────────────────────────── */

function RelaySwap({ relay, typed }: { relay: string | null; typed: string }) {
  const { c } = useColors();
  return (
    <View
      className="gap-2 rounded-2xl border p-4"
      style={{ borderColor: c("ar-line"), backgroundColor: c("ar-surface", 0.6) }}
    >
      <View className="flex-row items-center gap-2">
        <EyeOff size={16} color={c("ar-text-faint")} />
        <Text
          numberOfLines={1}
          className="flex-1 text-[13px] text-ar-faint"
          style={{ textDecorationLine: "line-through" }}
        >
          {maskRelay(relay)}
        </Text>
      </View>
      <View className="flex-row items-center gap-2">
        <Mail size={16} color={c("ar-green")} />
        <Text
          numberOfLines={1}
          className={`flex-1 text-[15px] font-semibold ${typed ? "text-ar-text" : "text-ar-faint"}`}
        >
          {typed || "your real email"}
        </Text>
        {typed ? (
          <Animated.View entering={ZoomIn}>
            <Check size={16} color={c("ar-green")} />
          </Animated.View>
        ) : null}
      </View>
    </View>
  );
}

function Heading({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-2">
      <Text className="font-hud text-[28px] font-bold leading-[32px] text-ar-text">{title}</Text>
      <Text className="text-[15px] leading-6 text-ar-dim">{children}</Text>
    </View>
  );
}

function Reason({
  icon: Icon,
  children,
}: {
  icon: typeof Gift;
  children: ReactNode;
}) {
  const { c } = useColors();
  return (
    <View className="flex-row items-center gap-3">
      <View
        className="h-8 w-8 items-center justify-center rounded-full"
        style={{ backgroundColor: c("ar-green", 0.15) }}
      >
        <Icon size={16} color={c("ar-green")} />
      </View>
      <Text className="flex-1 text-[14px] text-ar-text">{children}</Text>
    </View>
  );
}

function Badge({ children }: { children: ReactNode }) {
  const { c } = useColors();
  return (
    <View
      className="h-16 w-16 items-center justify-center rounded-2xl"
      style={{ backgroundColor: c("ar-green", 0.15) }}
    >
      {children}
    </View>
  );
}

function Avatar({ uri, name, size }: { uri: string | null; name: string; size: number }) {
  const { c } = useColors();
  const initial = name.trim()[0]?.toUpperCase() ?? "";
  return (
    <View
      className="items-center justify-center overflow-hidden rounded-full border"
      style={{
        width: size,
        height: size,
        borderColor: c("ar-line"),
        backgroundColor: c("ar-surface-2"),
      }}
    >
      {uri ? (
        <Image source={{ uri }} style={{ width: size, height: size }} contentFit="cover" />
      ) : initial ? (
        <Text className="font-semibold text-ar-dim" style={{ fontSize: size * 0.38 }}>
          {initial}
        </Text>
      ) : (
        <Camera size={size * 0.3} color={c("ar-text-dim")} />
      )}
    </View>
  );
}

function Field(props: TextInputProps) {
  const { c, theme } = useColors();
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      autoCorrect={false}
      // The app's theme, not the phone's (they differ when Appearance is set).
      keyboardAppearance={theme}
      placeholderTextColor={c("ar-text-faint")}
      {...props}
      onFocus={(e) => {
        setFocused(true);
        props.onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        props.onBlur?.(e);
      }}
      style={{
        height: 52,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: focused ? c("ar-green", 0.7) : c("ar-line"),
        backgroundColor: c("ar-surface", 0.92),
        paddingHorizontal: 16,
        fontFamily: BODY,
        fontSize: 16,
        color: c("ar-text"),
      }}
    />
  );
}

function Primary({
  children,
  onPress,
  disabled,
  busy,
  icon,
}: {
  children: ReactNode;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  /** After the label (icons can't go inside a Text). */
  icon?: ReactNode;
}) {
  const { c } = useColors();
  const [pressed, setPressed] = useState(false);
  const off = (disabled ?? false) || (busy ?? false);
  // Plain style object, no className: NativeWind drops a style *function*
  // when it merges classes, which left the button with no background.
  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      disabled={off}
      accessibilityRole="button"
      accessibilityState={{ disabled: off, busy: busy ?? false }}
      style={{
        height: 52,
        borderRadius: 16,
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        backgroundColor: c("ar-green"),
        opacity: disabled ? 0.4 : pressed ? 0.85 : 1,
      }}
    >
      {busy && <ActivityIndicator size="small" color={c("ar-green-ink")} />}
      <Text className="text-[16px] font-bold" style={{ color: c("ar-green-ink") }}>
        {children}
      </Text>
      {icon}
    </Pressable>
  );
}

function FormError({ message }: { message: string | null }) {
  const { c } = useColors();
  if (!message) return null;
  return (
    <Animated.View
      entering={FadeIn}
      accessibilityRole="alert"
      className="rounded-2xl border px-3.5 py-2.5"
      style={{ borderColor: c("ar-danger", 0.4), backgroundColor: c("ar-danger", 0.1) }}
    >
      <Text className="text-[13px] leading-5" style={{ color: c("ar-danger") }}>
        {message}
      </Text>
    </Animated.View>
  );
}

function Legal() {
  return (
    <Text className="text-center text-[12px] leading-5 text-ar-faint">
      By continuing you agree to the{" "}
      <Text className="underline" onPress={() => void Linking.openURL(LEGAL.terms)}>
        Terms
      </Text>{" "}
      and{" "}
      <Text className="underline" onPress={() => void Linking.openURL(LEGAL.privacy)}>
        Privacy Policy
      </Text>
      .
    </Text>
  );
}
