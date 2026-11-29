"use client";

import { Switch } from "@wadzzo/ui/components/switch";

import { useEditor } from "../state/editor-store";

/** "Editing the light map · Both": which of the two styles a change goes to. */
export function ThemeScope() {
  const linked = useEditor((s) => s.linkThemes);
  const setLinked = useEditor((s) => s.setLinkThemes);
  const theme = useEditor((s) => s.theme);
  return (
    <div className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2 text-[12px]">
      <span className="text-muted-foreground">
        Editing the <b className="text-foreground">{linked ? "light and dark" : theme}</b> map
      </span>
      <label className="flex items-center gap-1.5">
        Both
        <Switch
          checked={linked}
          onCheckedChange={setLinked}
          aria-label="Change light and dark together"
        />
      </label>
    </div>
  );
}
