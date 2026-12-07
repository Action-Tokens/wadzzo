import type * as React from "react";

import { TabsList as BaseList, TabsTrigger as BaseTrigger } from "../components/tabs";
import { cn } from "../lib/cn";

export { TabCount, Tabs, TabsContent, tabsListVariants } from "../components/tabs";

/** `default`: a rounded tray with chunky pills; `line`: big condensed labels over a thick underline. */
export function TabsList({
  className,
  size = "default",
  ...props
}: React.ComponentProps<typeof BaseList> & { size?: "default" | "sm" }) {
  return (
    <BaseList
      data-size={size}
      className={cn(
        "data-[variant=default]:bg-surface-2 rounded-2xl data-[variant=default]:p-1",
        "group-data-[orientation=horizontal]/tabs:data-[variant=default]:data-[size=default]:h-12",
        "group-data-[orientation=horizontal]/tabs:data-[variant=default]:data-[size=sm]:h-10",
        "data-[variant=line]:border-foreground/[0.08] data-[variant=line]:rounded-none data-[variant=line]:border-b",
        className,
      )}
      {...props}
    />
  );
}

export function TabsTrigger({ className, ...props }: React.ComponentProps<typeof BaseTrigger>) {
  return (
    <BaseTrigger
      className={cn(
        "font-hud tracking-wide uppercase",
        // No focus box around a tab when it's picked: the underline / fill already shows which one
        // is open. Keyboard focus still darkens the label.
        "focus-visible:text-foreground focus-visible:border-transparent focus-visible:ring-0 focus-visible:outline-none",
        "group-data-[variant=default]/tabs-list:blob group-data-[variant=default]/tabs-list:data-[state=active]:bg-primary group-data-[variant=default]/tabs-list:data-[state=active]:text-primary-foreground group-data-[variant=default]/tabs-list:data-[state=active]:shadow-none",
        "group-data-[variant=default]/tabs-list:group-data-[size=default]/tabs-list:px-4 group-data-[variant=default]/tabs-list:group-data-[size=default]/tabs-list:text-base",
        "group-data-[variant=default]/tabs-list:group-data-[size=sm]/tabs-list:min-w-0 group-data-[variant=default]/tabs-list:group-data-[size=sm]/tabs-list:flex-auto group-data-[variant=default]/tabs-list:group-data-[size=sm]/tabs-list:px-2 group-data-[variant=default]/tabs-list:group-data-[size=sm]/tabs-list:text-xs",
        "group-data-[variant=line]/tabs-list:after:bg-primary group-data-[variant=line]/tabs-list:px-3.5 group-data-[variant=line]/tabs-list:py-3 group-data-[variant=line]/tabs-list:text-xl group-data-[variant=line]/tabs-list:after:h-[3px]",
        className,
      )}
      {...props}
    />
  );
}
