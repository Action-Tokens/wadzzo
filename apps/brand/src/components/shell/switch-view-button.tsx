import { Shield, Undo2 } from "lucide-react";
import Link from "next/link";

import { cn } from "@wadzzo/ui/lib/cn";

import { ADMIN_HOME, type PortalView } from "./access-rules";

/**
 * Bottom of the menu, for admins who also have a brand: to the admin view and back. In the admin
 * view it shares its row with the brand picker, so it is narrow there and says just "Creator".
 */
export function SwitchViewButton({
  view,
  collapsed = false,
  onNavigate,
}: {
  view: PortalView;
  collapsed?: boolean;
  onNavigate?: () => void;
}) {
  const toAdmin = view === "creator";
  const label = toAdmin ? "Switch to Admin" : "Back to Creator";
  const Icon = toAdmin ? Shield : Undo2;
  const href = toAdmin ? ADMIN_HOME : "/pins";
  if (collapsed)
    return (
      <Link
        href={href}
        title={label}
        aria-label={label}
        className="bg-side-mint text-side-ink flex size-11 items-center justify-center rounded-full transition-transform duration-200 hover:scale-110"
      >
        <Icon className="size-5" strokeWidth={2.4} />
      </Link>
    );
  return (
    <Link
      href={href}
      onClick={onNavigate}
      title={label}
      aria-label={label}
      className={cn(
        "bg-side-mint text-side-ink flex items-center justify-center gap-2 rounded-xl transition-transform duration-200 hover:scale-[1.02]",
        toAdmin ? "h-10 flex-1" : "h-12 shrink-0 px-3.5",
      )}
    >
      <Icon className="size-4" strokeWidth={2.6} />
      <span className="display text-lg leading-none">{toAdmin ? label : "Creator"}</span>
    </Link>
  );
}
