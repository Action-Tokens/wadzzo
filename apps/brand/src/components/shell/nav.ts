import {
  CalendarSearch,
  BarChart3,
  Building2,
  Smartphone,
  CalendarDays,
  ClipboardCheck,
  Code2,
  FileText,
  Frame,
  Gift,
  Map,
  MapPin,
  Plus,
  Shield,
  Store,
  Target,
  Users,
  UserCheck,
  Wallet2,
  Ticket,
  Radar,
  ImagePlus,
  ScrollText,
  Palette,
  type LucideIcon,
  MapPinned,
  LayoutTemplate,
  Shapes,
  Sparkles,
} from "lucide-react";

/**
 * The portal's navigation, defined once. The desktop sidebar, the phone tab
 * bar and its "More" and "Create" sheets all read from here, so they can't
 * drift apart.
 *
 * `gated`: needs the brand's nav permission (an admin grants it — the
 * "Nav Permission" switch in Admin › Creators).
 */
export type NavItem = {
  href: string;
  label: string;
  shortLabel?: string;
  icon: LucideIcon;
  gated?: boolean;
  /** Extra path prefixes that count as "this section" (merged/old routes). */
  match?: string[];
  /** Sub-paths that belong to another nav item (e.g. /pins/manage under /pins). */
  exclude?: string[];
  /** Only Wadzzo (root-platform) admins see it. */
  superAdmin?: boolean;
};

export type NavGroup = { label: string; items: NavItem[] };

/** The creator view's menu, in three sections: the map and its tools, what fans get, the numbers. */
export const BRAND_NAV: NavGroup[] = [
  {
    label: "Drops",
    items: [
      {
        href: "/pins",
        label: "Map",
        icon: Map,
        exclude: ["/pins/manage", "/pins/templates", "/pins/studio"],
      },
      {
        href: "/pins/manage",
        label: "Pin management",
        shortLabel: "Pins",
        icon: MapPin,
      },
      // Fans' finds on the brand's platform, the same for all its brands (docs/mural-review).
      { href: "/murals", label: "Mural review", shortLabel: "Murals", icon: Frame },
      { href: "/events", label: "Events", icon: CalendarDays },
      { href: "/pins/templates", label: "Templates", icon: LayoutTemplate },
      { href: "/pins/studio", label: "Pin shapes", icon: Shapes },
      { href: "/embeds", label: "Embed", icon: Code2 },
      { href: "/redeem", label: "Redeem", icon: Ticket },
    ],
  },
  {
    label: "Content",
    items: [
      { href: "/posts", label: "Posts", icon: FileText, gated: true },
      { href: "/bounties", label: "Bounties", icon: Target, gated: true },
      { href: "/stores", label: "Stores", icon: Store, gated: true },
      { href: "/gifts", label: "Gifts", icon: Gift, gated: true },
      { href: "/membership", label: "Membership", icon: Wallet2, gated: true },
    ],
  },
  {
    label: "Insights",
    items: [
      { href: "/reports", label: "Reports", icon: BarChart3 },
      { href: "/ai", label: "AI & credits", shortLabel: "AI", icon: Sparkles },
    ],
  },
];

/**
 * The admin view's menu, in four sections: what's on the map and what fans get (named as in the
 * brand menu), the people, and running the platform.
 */
export const ADMIN_NAV: NavGroup[] = [
  {
    label: "Drops",
    items: [
      { href: "/admin/maps", label: "Map", icon: Map },
      // For the brands chosen at the bottom of the menu, named as in the creator view.
      { href: "/admin/pins/manage", label: "Pin management", shortLabel: "Pins", icon: MapPin },
      // No "Hunt review": hunts go live without review (docs/hunts). The page is still at /admin/hunts.
      {
        href: "/admin/pins",
        label: "Pin review",
        shortLabel: "Review",
        icon: ClipboardCheck,
        exclude: ["/admin/pins/manage", "/admin/pins/templates", "/admin/pins/studio"],
      },
      { href: "/admin/murals", label: "Mural review", shortLabel: "Murals", icon: Frame },
      {
        href: "/admin/event-finder",
        label: "Auto event pins",
        shortLabel: "Auto events",
        icon: CalendarSearch,
      },
      { href: "/admin/events", label: "Events", icon: CalendarDays },
      { href: "/admin/pins/templates", label: "Templates", icon: LayoutTemplate },
      { href: "/admin/pins/studio", label: "Pin shapes", icon: Shapes },
      { href: "/admin/embeds", label: "Embed", icon: Code2 },
      { href: "/admin/redeem", label: "Redeem", icon: Ticket },
      { href: "/admin/home-area", label: "Home area", shortLabel: "Area", icon: MapPinned },
    ],
  },
  {
    // The chosen brands' own pages (docs/admin-brand-pages). No Gifts: they come out of the
    // brand's own wallet.
    label: "Content",
    items: [
      { href: "/admin/posts", label: "Posts", icon: FileText },
      { href: "/admin/bounties", label: "Bounties", icon: Target },
      { href: "/admin/stores", label: "Stores", icon: Store },
      { href: "/admin/membership", label: "Membership", icon: Wallet2 },
    ],
  },
  {
    label: "People",
    items: [
      { href: "/admin/creators", label: "Creators", icon: UserCheck },
      { href: "/admin/users", label: "Users", icon: Users },
      { href: "/admin/admins", label: "Admins", icon: Shield },
    ],
  },
  {
    label: "Administrative",
    items: [
      { href: "/admin/reports", label: "Reports", icon: BarChart3 },
      { href: "/admin/ai", label: "AI usage", shortLabel: "AI", icon: Sparkles },
      { href: "/admin/audit", label: "Audit log", shortLabel: "Audit", icon: ScrollText },
      { href: "/admin/holidays", label: "Themes", icon: Palette },
      { href: "/admin/platforms", label: "Platforms", icon: Building2, superAdmin: true },
      {
        href: "/admin/app-releases",
        label: "App releases",
        shortLabel: "Releases",
        icon: Smartphone,
        superAdmin: true,
      },
    ],
  },
];

/**
 * An admin without a working brand only sees admin screens, so give them a way to their own brand:
 * join (no brand yet), finish (brand created but never sent for approval), pending (waiting for review).
 */
export type BrandEntry = "join" | "finish" | "pending";
export function brandEntryGroup(entry: BrandEntry): NavGroup {
  const item: NavItem =
    entry === "join"
      ? {
          href: "/onboarding",
          label: "Join as a brand",
          shortLabel: "Brand",
          icon: Store,
        }
      : entry === "finish"
        ? {
            href: "/pins",
            label: "Finish brand setup",
            shortLabel: "Brand",
            icon: Store,
          }
        : {
            href: "/pins",
            label: "My brand application",
            shortLabel: "Brand",
            icon: Store,
          };
  return { label: "Brand", items: [item] };
}

/** The admin menu as this admin sees it: Wadzzo-only items need a Wadzzo admin. */
export function adminNavFor(isSuperAdmin: boolean): NavGroup[] {
  return ADMIN_NAV.map((g) => ({
    ...g,
    items: g.items.filter((i) => !i.superAdmin || isSuperAdmin),
  })).filter((g) => g.items.length);
}

/** Phone tab bar: Map · Stores · [AR] · Bounties · Pins (decided; Create and Menu are in the header). */
export const MOBILE_TABS: { left: NavItem[]; right: NavItem[] } = {
  left: [
    {
      href: "/pins",
      label: "Map",
      icon: Map,
      exclude: ["/pins/manage", "/pins/templates", "/pins/studio"],
    },
    { href: "/stores", label: "Stores", icon: Store, gated: true },
  ],
  right: [
    { href: "/bounties", label: "Bounties", icon: Target, gated: true },
    { href: "/pins/manage", label: "Pin management", shortLabel: "Pins", icon: MapPin },
  ],
};

/** What the "+ Create" button (phone) / "Create" menu (desktop) offers. */
export const CREATE_ACTIONS: (NavItem & { description: string })[] = [
  {
    href: "/pins/new",
    label: "New pin",
    icon: MapPin,
    description: "A drop on the map fans can collect",
  },
  {
    href: "/pins/hotspots/new",
    label: "New hotspot",
    icon: Radar,
    description: "An area that keeps dropping pins",
  },
  {
    href: "/bounties/new",
    label: "New bounty",
    icon: Target,
    description: "A task with a reward",
    gated: true,
  },
  {
    href: "/posts/new",
    label: "New post",
    icon: FileText,
    description: "Share with your followers",
    gated: true,
  },
  {
    href: "/stores/new",
    label: "New asset",
    icon: ImagePlus,
    description: "An NFT or item for your store",
    gated: true,
  },
  {
    href: "/events/new",
    label: "New event",
    icon: CalendarDays,
    description: "A date fans can RSVP to",
  },
];

export const CREATE_ICON = Plus;
export const REDEEM_ICON = Ticket;

export function isActive(pathname: string, item: NavItem) {
  const under = (p: string) => pathname === p || pathname.startsWith(p + "/");
  if (item.exclude?.some(under)) return false;
  const prefixes = [item.href, ...(item.match ?? [])];
  return prefixes.some((p) => pathname === p || pathname.startsWith(p + "/"));
}
