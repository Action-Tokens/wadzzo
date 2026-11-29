"use client";

import { useEffect, useState } from "react";

import {
  classicGroupsFor,
  groupStandardSchema,
  hasWadzzoBuildings,
  readBuildings,
  readGroup,
  setBuildingsHeight,
  setBuildingsOpacity,
  setGroupColor,
  setGroupScale,
  setGroupVisible,
  setRoofColor,
  setWallColor,
  setWallTexture,
  standardControl,
  standardLabel,
  type StandardSchema,
  type StyleSpecification,
} from "@wadzzo/map-style";
import { Switch } from "@wadzzo/ui/components/switch";

import { useEditorMap } from "../map-canvas";
import { useEditor } from "../state/editor-store";
import {
  ColorControl,
  ControlRow,
  EnumControl,
  SliderControl,
  SwitchControl,
  TextControl,
} from "../ui/controls";
import { PanelEmpty, PanelSection } from "../ui/panel";
import { useStyleEdit } from "./use-style-edit";

/**
 * Simple mode's Style tab (docs/map-editor §8.3): the Standard config form for styles with
 * imports, the Wadzzo buildings section, and the friendly layer groups for classic styles.
 */
export function StylePanel() {
  const style = useEditor((s) => s.doc?.styles[s.theme]);
  const theme = useEditor((s) => s.theme);
  const linked = useEditor((s) => s.linkThemes);
  const setLinked = useEditor((s) => s.setLinkThemes);
  if (!style) return null;
  const imports = style.imports ?? [];
  return (
    <div className="divide-y">
      <label className="flex items-center gap-2 px-4 py-3 text-xs">
        <Switch
          checked={linked}
          onCheckedChange={setLinked}
          aria-label="Change light and dark together"
        />
        <span>
          Change light and dark together
          {!linked && (
            <span className="text-muted-foreground block">Editing the {theme} map only</span>
          )}
        </span>
      </label>
      {imports.map((imp) => (
        <StandardForm key={imp.id} importId={imp.id} config={imp.config ?? {}} />
      ))}
      {hasWadzzoBuildings(style) && <BuildingsSection style={style} />}
      {imports.length === 0 && <ClassicForm style={style} />}
    </div>
  );
}

/* ----------------------------------------------------------------------------------------- */
/* Standard (imports)                                                                         */

/** The import's live schema, refreshed whenever the map loads a new style. */
export function useImportSchema(importId: string): StandardSchema | null {
  const map = useEditorMap();
  const [schema, setSchema] = useState<StandardSchema | null>(null);
  useEffect(() => {
    if (!map) return;
    const read = () => {
      try {
        setSchema((map.getSchema(importId) as StandardSchema | null | undefined) ?? null);
      } catch {
        setSchema(null);
      }
    };
    read();
    map.on("style.load", read);
    return () => {
      map.off("style.load", read);
    };
  }, [map, importId]);
  return schema;
}

const ENUM_NAMES: Record<string, string> = {
  custom: "Template",
  monochrome: "Mono",
};

/**
 * The basemap's options: all of them in groups, or with `only` just those keys under
 * "Properties" (one part of the basemap, picked in the Layers list).
 */
export function StandardForm({
  importId,
  config,
  only,
}: {
  importId: string;
  config: Record<string, unknown>;
  only?: readonly string[];
}) {
  const map = useEditorMap();
  const schema = useImportSchema(importId);
  const edit = useStyleEdit();
  if (!schema) return <PanelEmpty>Loading the basemap&apos;s options…</PanelEmpty>;

  const set = (key: string, value: unknown) => {
    // Hot path: show it now; the style diff catches up on the next frame.
    try {
      map?.setConfigProperty(importId, key, value);
    } catch {
      // The diff applies it anyway.
    }
    edit(`config:${importId}:${key}`, (style) => {
      const imp = style.imports?.find((i) => i.id === importId);
      if (!imp) return;
      (imp.config ??= {})[key] = value;
    });
  };
  const reset = (key: string) => {
    try {
      map?.setConfigProperty(importId, key, schema[key]?.default);
    } catch {
      // As above.
    }
    edit(`config:${importId}:${key}`, (style) => {
      const imp = style.imports?.find((i) => i.id === importId);
      if (imp?.config) delete imp.config[key];
    });
  };

  return (
    <>
      {(only
        ? [{ id: "only", title: "Properties", keys: only.filter((k) => k in schema) }]
        : groupStandardSchema(schema)
      ).map((group) => (
        <PanelSection
          key={group.id}
          title={group.title}
          collapsible={!only}
          defaultOpen={group.id !== "more"}
        >
          <div className="space-y-3">
            {group.keys.map((key) => {
              const option = schema[key]!;
              const changed = key in config;
              const value = changed ? config[key] : option.default;
              const control = standardControl(key, option);
              const label = standardLabel(key);
              const props = { label, changed, onReset: () => reset(key) };
              switch (control.kind) {
                case "color":
                  return (
                    <ControlRow key={key} {...props}>
                      <ColorControl
                        label={label}
                        value={typeof value === "string" ? value : null}
                        onChange={(c) => set(key, c)}
                      />
                    </ControlRow>
                  );
                case "boolean":
                  return (
                    <ControlRow key={key} {...props}>
                      <SwitchControl
                        label={label}
                        checked={value === true}
                        onChange={(v) => set(key, v)}
                      />
                    </ControlRow>
                  );
                case "number":
                  return (
                    <ControlRow key={key} {...props} stacked>
                      <SliderControl
                        label={label}
                        value={typeof value === "number" ? value : control.min}
                        min={control.min}
                        max={control.max}
                        step={control.step}
                        onChange={(v) => set(key, v)}
                      />
                    </ControlRow>
                  );
                case "enum": {
                  // "custom" needs the template's colour data: only offer it when it's in use.
                  const values = control.values.filter(
                    (v) => v !== "custom" || value === "custom" || "theme-data" in config,
                  );
                  return (
                    <ControlRow key={key} {...props} stacked>
                      <EnumControl
                        label={label}
                        value={String(value)}
                        values={values}
                        names={ENUM_NAMES}
                        onChange={(v) => set(key, v)}
                      />
                    </ControlRow>
                  );
                }
                default:
                  return (
                    <ControlRow key={key} {...props} stacked>
                      <TextControl
                        label={label}
                        value={typeof value === "string" ? value : JSON.stringify(value ?? "")}
                        onChange={(v) => set(key, v)}
                      />
                    </ControlRow>
                  );
              }
            })}
          </div>
        </PanelSection>
      ))}
    </>
  );
}

/* ----------------------------------------------------------------------------------------- */
/* Wadzzo buildings                                                                           */

const times = (v: number) => `${v.toFixed(1)}×`;
const percent = (v: number) => `${Math.round(v * 100)}%`;

function BuildingsSection({ style }: { style: StyleSpecification }) {
  const edit = useStyleEdit();
  const b = readBuildings(style);
  return (
    <PanelSection title="Buildings" collapsible>
      <div className="space-y-3">
        <ControlRow label="Window textures" hint="Off: walls use one colour.">
          <SwitchControl
            label="Window textures"
            checked={b.textured}
            onChange={(v) => edit("bld:texture", (s) => setWallTexture(s, v))}
          />
        </ControlRow>
        <ControlRow label="Wall colour" disabled={b.textured}>
          <ColorControl
            label="Wall colour"
            value={b.wallColor}
            disabled={b.textured}
            onChange={(c) => edit("bld:wall", (s) => setWallColor(s, c))}
          />
        </ControlRow>
        <ControlRow label="Roof colour">
          <ColorControl
            label="Roof colour"
            value={b.roofColor}
            varies={b.roofVaries}
            onChange={(c) => edit("bld:roof", (s) => setRoofColor(s, c))}
          />
        </ControlRow>
        <ControlRow
          label="Height"
          stacked
          changed={b.height !== 1}
          onReset={() => edit("bld:height", (s) => setBuildingsHeight(s, 1))}
        >
          <SliderControl
            label="Height"
            value={b.height}
            min={0.5}
            max={3}
            step={0.1}
            format={times}
            onChange={(v) => edit("bld:height", (s) => setBuildingsHeight(s, v))}
          />
        </ControlRow>
        <ControlRow
          label="Opacity"
          stacked
          changed={b.opacity !== 1}
          onReset={() => edit("bld:opacity", (s) => setBuildingsOpacity(s, 1))}
        >
          <SliderControl
            label="Opacity"
            value={b.opacity}
            min={0.2}
            max={1}
            step={0.05}
            format={percent}
            onChange={(v) => edit("bld:opacity", (s) => setBuildingsOpacity(s, v))}
          />
        </ControlRow>
      </div>
    </PanelSection>
  );
}

/* ----------------------------------------------------------------------------------------- */
/* Classic groups                                                                             */

function ClassicForm({ style }: { style: StyleSpecification }) {
  const edit = useStyleEdit();
  const groups = classicGroupsFor(style);
  if (!groups.length)
    return (
      <PanelEmpty>
        This style&apos;s layers don&apos;t match the simple groups. Use Advanced mode to edit them
        one by one.
      </PanelEmpty>
    );
  return (
    <PanelSection title="Map features">
      <div className="space-y-4">
        {groups.map((g) => {
          const state = readGroup(style, g);
          const visible = state.visible !== false;
          return (
            <div key={g.id} className="space-y-2">
              <div className="flex items-center gap-2 text-sm">
                <SwitchControl
                  label={`Show ${g.title}`}
                  checked={visible}
                  onChange={(v) => edit(`grp:${g.id}:vis`, (s) => setGroupVisible(s, g, v))}
                />
                <span className="flex-1 truncate font-medium">
                  {g.title}
                  {state.visible === "mixed" && (
                    <span className="text-muted-foreground text-xs"> (partly)</span>
                  )}
                </span>
                <ColorControl
                  label={`${g.title} colour`}
                  value={state.sample}
                  varies={state.colorVaries}
                  disabled={!visible}
                  onChange={(c) => edit(`grp:${g.id}:color`, (s) => setGroupColor(s, g, c))}
                />
              </div>
              {g.scale && visible && (
                <div className="pl-11">
                  <ControlRow
                    label={g.scale === "width" ? "Width" : "Size"}
                    stacked
                    changed={state.scale !== 1}
                    onReset={() => edit(`grp:${g.id}:scale`, (s) => setGroupScale(s, g, 1))}
                  >
                    <SliderControl
                      label={`${g.title} ${g.scale}`}
                      value={state.scale}
                      min={0.5}
                      max={3}
                      step={0.1}
                      format={times}
                      onChange={(v) => edit(`grp:${g.id}:scale`, (s) => setGroupScale(s, g, v))}
                    />
                  </ControlRow>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </PanelSection>
  );
}
