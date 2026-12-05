"use client";

import {
  Camera,
  Check,
  Contrast,
  Copy,
  KeyRound,
  LogOut,
  Monitor,
  Loader2,
  Moon,
  Palette,
  Pencil,
  Ruler,
  Settings,
  Sun,
  UserRound,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { signOut } from "next-auth/react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTheme } from "next-themes";
import { useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from "react";
import toast from "react-hot-toast";

import { SignedIn } from "~/components/shell/sign-in-prompt";
import { Button } from "@wadzzo/ui/poster/button";
import { Input } from "@wadzzo/ui/poster/fields";
import { Textarea } from "@wadzzo/ui/poster/fields";
import { useRequireAuth } from "~/hooks/use-require-auth";
import { isCustodialWallet } from "@wadzzo/wallet/shared";
import { describeFile, putFile } from "~/lib/upload";
import { cn } from "@wadzzo/ui/lib/cn";
import { PageBody } from "@wadzzo/ui/poster/page-header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@wadzzo/ui/poster/tabs";
import { abbreviateAddress } from "@wadzzo/utils/address";
import { Avatar } from "@wadzzo/ui/patterns/person";
import { Skeleton } from "@wadzzo/ui/patterns/skeleton";
import { api, type RouterOutputs } from "~/utils/api";
import { platformBranding } from "@wadzzo/platform/branding";
import {
  defaultUnits,
  saveUnitsChoice,
  units as currentUnits,
  type DistanceUnits,
} from "@wadzzo/platform/units";

type Me = NonNullable<RouterOutputs["user"]["me"]>;

const BIO_MAX = 200;
const UNIT_OPTIONS: { id: DistanceUnits; label: string; sample: string }[] = [
  { id: "imperial", label: "Feet & miles", sample: "250 ft · 1.2 mi" },
  { id: "metric", label: "Meters & km", sample: "75 m · 1.9 km" },
];
/** The choice only changes here through a reload, so there is nothing to listen to. */
const noSubscribe = () => () => undefined;
const THEMES: { id: string; label: string; icon: LucideIcon }[] = [
  { id: "light", label: "Light", icon: Sun },
  { id: "dark", label: "Dark", icon: Moon },
  { id: "contrast", label: "High contrast", icon: Contrast },
  { id: "system", label: "System", icon: Monitor },
];

export function SettingsPage() {
  return (
    <SignedIn icon={Settings} title="Settings" description="Sign in to edit your profile.">
      <SettingsView />
    </SignedIn>
  );
}

/**
 * Laid out like a profile page: cover and picture up top, then everything to edit on one screen.
 * Full width of the page (no centred max width), like the brand portal's settings page.
 */
function SettingsView() {
  const me = api.user.me.useQuery();
  if (me.isLoading || !me.data) {
    return (
      <div>
        <Skeleton className="h-[34svh] max-h-[380px] min-h-[220px] rounded-none" />
        <PageBody wide className="max-w-none space-y-4">
          <Skeleton className="h-24 w-72 rounded-2xl" />
          <Skeleton className="h-64 rounded-2xl" />
        </PageBody>
      </div>
    );
  }
  return <SettingsLayout me={me.data} />;
}

type Tab = "profile" | "appearance";
const TABS: { id: Tab; label: string; icon: LucideIcon }[] = [
  { id: "profile", label: "Profile", icon: UserRound },
  { id: "appearance", label: "Appearance", icon: Palette },
];

/**
 * Like the brand portal's settings page: the hero (cover, picture, name, account details), then
 * tabs. The open tab is in the URL (`?tab=appearance`) so a link or reload keeps it.
 */
function SettingsLayout({ me }: { me: Me }) {
  const router = useRouter();
  const search = useSearchParams();
  const pathname = usePathname() ?? "/settings";
  const param = search?.get("tab");
  const tab: Tab = TABS.some((t) => t.id === param) ? (param as Tab) : "profile";
  const setTab = (t: string) =>
    router.replace(t === "profile" ? pathname : `${pathname}?tab=${t}`, { scroll: false });

  // Edit profile opens the Profile tab and puts the cursor in the name field.
  const editProfile = () => {
    setTab("profile");
    setTimeout(() => {
      const field = document.getElementById("profile-name");
      field?.scrollIntoView({ behavior: "smooth", block: "center" });
      field?.focus({ preventScroll: true });
    }, 50);
  };

  return (
    <div>
      <h1 className="sr-only">Settings</h1>
      <PageBody wide className="max-w-none">
        <ProfileHeader me={me} onEdit={editProfile} />
        <AccountDetails me={me} />
        <Tabs value={tab} onValueChange={setTab} className="mt-8">
          <TabsList variant="line" className="h-auto w-full flex-wrap justify-start">
            {TABS.map((t) => (
              <TabsTrigger
                key={t.id}
                value={t.id}
                className="flex-none group-data-[variant=line]/tabs-list:px-2.5 group-data-[variant=line]/tabs-list:text-base"
              >
                <t.icon /> {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value="profile" className="mt-5">
            <ProfileForm me={me} />
          </TabsContent>
          <TabsContent value="appearance" className="mt-5">
            <AppearanceCard />
          </TabsContent>
        </Tabs>
      </PageBody>
    </div>
  );
}

/** Upload one image (profile picture or cover) straight to storage; returns its URL. */
function useImageUpload() {
  const sign = api.user.imageUploadUrl.useMutation();
  const [progress, setProgress] = useState<number | null>(null);
  const upload = async (file: File) => {
    setProgress(0);
    try {
      const { uploadUrl, fileUrl } = await sign.mutateAsync(await describeFile(file));
      await putFile(uploadUrl, file, setProgress);
      return fileUrl;
    } finally {
      setProgress(null);
    }
  };
  return { upload, progress };
}

/**
 * The same header as the brand portal's settings page: cover with the picture overlapping it,
 * name, bio and join date beside it. Cover and picture each have their own change button and
 * save as soon as the upload finishes.
 */
function ProfileHeader({ me, onEdit }: { me: Me; onEdit: () => void }) {
  const utils = api.useUtils();
  const avatarUp = useImageUpload();
  const coverUp = useImageUpload();
  const avatarInput = useRef<HTMLInputElement>(null);
  const coverInput = useRef<HTMLInputElement>(null);
  const update = api.user.update.useMutation({
    onSuccess: () => void utils.user.me.invalidate(),
  });
  const busy = update.isPending || avatarUp.progress !== null || coverUp.progress !== null;

  const pick = async (file: File | undefined, which: "image" | "coverImage") => {
    if (!file) return;
    try {
      const url = await (which === "image" ? avatarUp : coverUp).upload(file);
      await update.mutateAsync({
        name: me.name ?? "Fan",
        bio: me.bio ?? undefined,
        image: me.image ?? undefined,
        coverImage: me.coverImage ?? undefined,
        [which]: url,
      });
      toast.success(which === "image" ? "Profile picture updated" : "Cover updated");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Upload failed");
    }
  };
  const accept = "image/jpeg,image/png,image/webp,image/gif";

  const busyCover = coverUp.progress !== null;
  const busyAvatar = avatarUp.progress !== null;
  return (
    <>
      {/* Same layout as the brand portal's settings page: cover, round picture overlapping its
          bottom-left corner, then name, bio and join date beside the picture. */}
      <div className="relative">
        <div className="from-primary/25 via-surface-2 to-primary/5 relative aspect-[851/315] max-h-72 w-full overflow-hidden rounded-xl border bg-gradient-to-br">
          {me.coverImage && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={me.coverImage} alt="" className="size-full object-cover" />
          )}
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => coverInput.current?.click()}
            className="absolute right-3 bottom-3 shadow-md"
          >
            {busyCover ? <Loader2 className="animate-spin" /> : <Camera />}
            {busyCover
              ? `Uploading ${coverUp.progress}%`
              : me.coverImage
                ? "Change cover"
                : "Add cover"}
          </Button>
          <input
            ref={coverInput}
            type="file"
            accept={accept}
            hidden
            onChange={(e) => void pick(e.target.files?.[0], "coverImage")}
          />
        </div>
        <div className="absolute -bottom-10 left-4 sm:-bottom-14 sm:left-6">
          <div className="relative">
            <Avatar
              src={me.image}
              name={me.name}
              className="border-background bg-card size-24 border-4 text-4xl sm:size-32"
            />
            <Button
              type="button"
              size="icon-sm"
              variant="secondary"
              disabled={busy}
              onClick={() => avatarInput.current?.click()}
              aria-label="Change profile picture"
              className="absolute right-1 bottom-1 rounded-full shadow-md"
            >
              {busyAvatar ? <Loader2 className="animate-spin" /> : <Camera />}
            </Button>
            <input
              ref={avatarInput}
              type="file"
              accept={accept}
              hidden
              onChange={(e) => void pick(e.target.files?.[0], "image")}
            />
          </div>
        </div>
        <div className="h-10 sm:hidden" />
      </div>

      <div className="mt-3 flex flex-wrap items-start justify-between gap-3 sm:mt-4 sm:pl-44">
        <div className="min-w-0">
          <p className="font-hud truncate text-2xl font-semibold sm:text-3xl">
            {me.name ?? "Your profile"}
          </p>
          {me.bio ? (
            <p className="text-muted-foreground mt-1 max-w-xl text-sm break-words whitespace-pre-line">
              {me.bio}
            </p>
          ) : (
            <button
              type="button"
              onClick={onEdit}
              className="text-muted-foreground mt-1 text-sm underline-offset-4 hover:underline"
            >
              Add a bio
            </button>
          )}
          {me.joinedAt && (
            <p className="text-muted-foreground mt-1.5 text-xs">
              Joined{" "}
              {new Date(me.joinedAt).toLocaleDateString("en-US", {
                month: "long",
                year: "numeric",
              })}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={onEdit}>
            <Pencil /> Edit profile
          </Button>
          <Button
            variant="outline"
            className="text-destructive hover:border-destructive hover:text-destructive"
            onClick={() => void signOut({ callbackUrl: "/" })}
          >
            <LogOut /> Sign out
          </Button>
        </div>
      </div>
    </>
  );
}

/** Name and bio (picture and cover are changed in the header). */
function ProfileForm({ me }: { me: Me }) {
  const utils = api.useUtils();
  const [name, setName] = useState(me.name ?? "");
  const [bio, setBio] = useState(me.bio ?? "");
  const update = api.user.update.useMutation({
    onSuccess: () => {
      toast.success("Profile saved");
      void utils.user.me.invalidate();
    },
  });
  const dirty = name.trim() !== (me.name ?? "") || bio.trim() !== (me.bio ?? "");

  const save = (e: FormEvent) => {
    e.preventDefault();
    update.mutate({
      name: name.trim(),
      bio: bio.trim() || undefined,
      image: me.image ?? undefined,
      coverImage: me.coverImage ?? undefined,
    });
  };

  return (
    <form onSubmit={save} className="glass space-y-5 self-start rounded-[1.4rem] p-5">
      <h2 className="display text-3xl">Profile</h2>
      <label className="block space-y-1.5">
        <span className="text-sm font-semibold">Display name</span>
        <Input
          id="profile-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          minLength={2}
          maxLength={100}
          required
        />
      </label>
      <label className="block space-y-1.5">
        <span className="flex justify-between text-sm font-semibold">
          Bio{" "}
          <span className="text-muted-foreground font-normal tabular-nums">
            {bio.length}/{BIO_MAX}
          </span>
        </span>
        <Textarea
          value={bio}
          onChange={(e) => setBio(e.target.value.slice(0, BIO_MAX))}
          rows={3}
          placeholder="A line about you"
          className="resize-none"
        />
      </label>
      {update.error && (
        <p className="tone-danger rounded-lg px-3 py-2 text-sm">{update.error.message}</p>
      )}
      <div className="flex justify-end">
        <Button
          type="submit"
          className="px-6"
          disabled={!dirty || update.isPending || name.trim().length < 2}
        >
          {update.isPending ? "Saving…" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}

function AppearanceCard() {
  const { theme, setTheme } = useTheme();
  // The server can't see the choice, so it renders the platform default; the browser corrects it.
  const units = useSyncExternalStore(noSubscribe, currentUnits, defaultUnits);
  const chooseUnits = (id: DistanceUnits) => {
    if (id === units) return;
    // Shared with the AR app and the brand portal (`@wadzzo/platform/units`).
    saveUnitsChoice(id);
    window.location.reload();
  };
  return (
    <section className="glass space-y-3 rounded-[1.4rem] p-5">
      <h2 className="display text-3xl">Appearance</h2>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="radiogroup" aria-label="Theme">
        {THEMES.map((t) => (
          <button
            key={t.id}
            type="button"
            role="radio"
            aria-checked={theme === t.id}
            onClick={() => setTheme(t.id)}
            className={cn(
              "blob flex flex-col items-center gap-1.5 p-3 text-sm font-bold transition-colors",
              theme === t.id
                ? "bg-primary text-primary-foreground"
                : "bg-surface-2 text-muted-foreground hover:text-foreground",
            )}
          >
            <t.icon className="size-5" strokeWidth={2.4} /> {t.label}
          </button>
        ))}
      </div>
      <h3 className="pt-2 font-bold">Distance units</h3>
      <p className="text-muted-foreground -mt-2 text-sm">
        Shared with the {platformBranding.name} AR app and brand portal.
      </p>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Distance units">
        {UNIT_OPTIONS.map((u) => (
          <button
            key={u.id}
            type="button"
            role="radio"
            aria-checked={units === u.id}
            onClick={() => chooseUnits(u.id)}
            className={cn(
              "blob flex flex-col items-center gap-0.5 p-3 text-sm font-bold transition-colors",
              units === u.id
                ? "bg-primary text-primary-foreground"
                : "bg-surface-2 text-muted-foreground hover:text-foreground",
            )}
          >
            <Ruler className="size-5" strokeWidth={2.4} /> {u.label}
            <span className="text-xs font-medium opacity-80">{u.sample}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

const SIGN_IN_LABEL: Record<string, string> = {
  emailPass: "Email",
  google: "Google",
  facebook: "Facebook",
  apple: "Apple",
  albedo: "Albedo",
  frieghter: "Freighter",
  xBull: "xBull",
  rabet: "Rabet",
  walletConnect: "WalletConnect",
  hana: "Hana",
  hotWallet: "Hot Wallet",
};

/** How I sign in and my Stellar address. */
/** One fact in the hero's row, styled like the brand portal's page-asset / your-page cards. */
function InfoCard({
  icon: Icon,
  label,
  children,
  action,
}: {
  icon: LucideIcon;
  label: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="bg-card border-foreground/10 flex items-center gap-3 rounded-[1.4rem] border-2 p-3">
      <span className="bg-primary/10 text-primary flex size-10 shrink-0 items-center justify-center rounded-lg">
        <Icon className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-hud text-muted-foreground text-[11px] font-semibold tracking-wider uppercase">
          {label}
        </p>
        <div className="truncate text-sm">{children}</div>
      </div>
      {action}
    </div>
  );
}

/** How I sign in, my Stellar address (copyable) and my wallet, as a row of cards in the hero. */
function AccountDetails({ me }: { me: Me }) {
  const { session } = useRequireAuth();
  const walletType = session?.user.walletType;
  const [copied, setCopied] = useState(false);
  const copy = () =>
    void navigator.clipboard.writeText(me.id).then(
      () => {
        setCopied(true);
        toast.success("Address copied");
        setTimeout(() => setCopied(false), 1500);
      },
      () => toast.error("Couldn't copy the address"),
    );

  return (
    <div className="mt-5 grid gap-2 md:grid-cols-2 xl:grid-cols-3">
      <InfoCard icon={UserRound} label="Signed in with">
        <b>{(walletType && SIGN_IN_LABEL[walletType]) ?? "Wallet"}</b>{" "}
        <span className="text-muted-foreground text-xs">
          {isCustodialWallet(walletType)
            ? `managed by ${platformBranding.name}`
            : "your own wallet"}
          {me.email ? ` · ${me.email}` : ""}
        </span>
      </InfoCard>

      <InfoCard
        icon={KeyRound}
        label="Stellar address"
        action={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="Copy address"
            title="Copy address"
            onClick={copy}
          >
            {copied ? <Check /> : <Copy />}
          </Button>
        }
      >
        <span className="font-mono" title={me.id}>
          {abbreviateAddress(me.id, 6)}
        </span>
      </InfoCard>

      <InfoCard
        icon={Wallet}
        label="Wallet"
        action={
          <Button variant="ghost" size="sm" asChild>
            <Link href="/wallet">Open wallet</Link>
          </Button>
        }
      >
        <span className="text-muted-foreground">Balances, payments and history</span>
      </InfoCard>
    </div>
  );
}
