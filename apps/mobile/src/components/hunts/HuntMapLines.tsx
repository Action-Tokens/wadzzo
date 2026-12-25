import { LineLayer, MarkerView, ShapeSource } from "@rnmapbox/maps";
import { Check, X } from "lucide-react-native";
import { memo, useMemo } from "react";
import { Pressable, View } from "react-native";

import { Text } from "~/components/ui/Text";
import { huntLabelSize, huntLabels, uprightAngle } from "~/lib/hunts/paper";
import { cutPuzzle } from "~/lib/hunts/puzzle";
import type { FanHunt } from "~/lib/hunts/types";

import { PuzzlePieceMark } from "./PuzzlePieceMark";

const BROWN = "#7a3d12";

/**
 * Port of the web's HuntMapLines: every live hunt on the fan map (docs/hunts), for everyone. The
 * dashed way, each spot as its puzzle piece (cut from the cover, or the brand's picture) with its
 * number, and the hunt's name along every line between two spots, sized to fit at this `zoom` and
 * never upside down (as on the brand map), which opens it. The spots' own pins aren't drawn under them (the map leaves them out).
 */
export const HuntMapLines = memo(function HuntMapLines({
  hunts,
  onOpen,
  selectedId,
  onSelectSpot,
  found,
  waiting,
  zoom,
  bearing,
}: {
  hunts: FanHunt[];
  /** The map's settled zoom: each hunt's name is sized to fit its line at it. */
  zoom: number;
  /** Which way the map is turned (degrees): the names stay along their lines and upright. */
  bearing: number;
  onOpen: (id: string) => void;
  /** The pin open in the sheet. */
  selectedId: string | null;
  onSelectSpot: (pinId: string) => void;
  /** Spots this fan found (their pin ids): a tick instead of the number. */
  found: Set<string>;
  /** Spots not open to this fan yet: faded. */
  waiting: Set<string>;
}) {
  const puzzles = useMemo(() => new Map(hunts.map((h) => [h.id, cutPuzzle(Math.max(h.spots.length, 1))])), [hunts]);
  const lines = useMemo(
    () => ({
      type: "FeatureCollection" as const,
      features: hunts.flatMap((h) =>
        h.path.map((coordinates) => ({
          type: "Feature" as const,
          properties: {},
          geometry: { type: "LineString" as const, coordinates },
        })),
      ),
    }),
    [hunts],
  );

  return (
    <>
      <ShapeSource id="hunt-lines" shape={lines}>
        <LineLayer
          id="hunt-lines-edge"
          style={{ lineColor: "#ffffff", lineWidth: 7, lineOpacity: 0.85, lineJoin: "round", lineCap: "round", lineEmissiveStrength: 1 }}
        />
        <LineLayer
          id="hunt-lines"
          aboveLayerID="hunt-lines-edge"
          style={{ lineColor: BROWN, lineWidth: 3.4, lineDasharray: [2.4, 2], lineEmissiveStrength: 1 }}
        />
      </ShapeSource>
      {hunts.flatMap((h) =>
        h.spots.map((s) => {
          const piece = puzzles.get(h.id)?.pieces[s.position - 1];
          if (!piece || !s.pinId) return null;
          const pinId = s.pinId;
          const end = s.position === h.spots.length;
          const done = found.has(pinId) || s.done;
          const selected = selectedId === pinId;
          return (
            <MarkerView key={`hunt-${h.id}-${pinId}`} coordinate={[s.lng, s.lat]} anchor={{ x: 0.5, y: 0.5 }} allowOverlap isSelected={selected}>
              <Pressable
                onPress={() => onSelectSpot(pinId)}
                accessibilityRole="button"
                accessibilityLabel={`${h.title}, spot ${s.position}${done ? ", found" : ""}`}
                style={selected ? { borderRadius: 10, borderWidth: 3, borderColor: "#ff9d1f" } : undefined}
              >
                <PuzzlePieceMark
                  piece={piece}
                  image={h.coverImage ?? h.brand.imageUrl}
                  size={52}
                  dimmed={!done && waiting.has(pinId)}
                  badgeColor={done ? "#1f9d55" : end ? "#b3261e" : BROWN}
                  badge={
                    done ? (
                      <Check size={11} strokeWidth={3.5} color="#fff" />
                    ) : end ? (
                      <X size={11} strokeWidth={3.5} color="#fff" />
                    ) : (
                      <Text className="font-hud text-[10px] font-bold text-white">{s.position}</Text>
                    )
                  }
                />
              </Pressable>
            </MarkerView>
          );
        }),
      )}
      {hunts.flatMap((h) =>
        huntLabels(h.path, h.spots).map((label, i) => {
          const { at } = label;
          const { fontSize, maxWidth } = huntLabelSize(label.metres, at.lat, zoom, h.title);
          return (
            <MarkerView key={`hunt-title-${h.id}-${i}`} coordinate={[at.lng, at.lat]} anchor={{ x: 0.5, y: 0.5 }} allowOverlap>
              <Pressable onPress={() => onOpen(h.id)} accessibilityRole="button" accessibilityLabel={`Open the hunt ${h.title}`}>
                <View
                  style={{
                    maxWidth,
                    borderRadius: 999,
                    borderWidth: 2,
                    borderColor: BROWN,
                    backgroundColor: "#f3dfb0",
                    paddingVertical: 1,
                    paddingHorizontal: 8,
                    shadowColor: "#000",
                    shadowOpacity: 0.25,
                    shadowRadius: 4,
                    shadowOffset: { width: 0, height: 2 },
                    transform: [{ rotate: `${uprightAngle(label.angle, bearing)}deg` }],
                  }}
                >
                  <Text numberOfLines={1} className="font-hud font-bold" style={{ color: "#5a2a08", fontSize, lineHeight: fontSize + 3 }}>
                    {h.title}
                  </Text>
                </View>
              </Pressable>
            </MarkerView>
          );
        }),
      )}
    </>
  );
});
