import { useId, type ReactNode } from "react";
import { View } from "react-native";
import Svg, { ClipPath, Defs, Image as SvgImage, Path } from "react-native-svg";

import { PUZZLE_HEIGHT, PUZZLE_WIDTH, type PuzzlePiece } from "~/lib/hunts/puzzle";

/**
 * Port of the web's PuzzlePieceMark (packages/ui/src/patterns/puzzle-piece.tsx): one piece of a
 * hunt's puzzle, cut from its picture, the way a spot shows on a map (docs/hunts). The picture is
 * the hunt's cover, or the brand's own picture until there is a cover. A badge (the spot's
 * number) sits in the middle.
 */
export function PuzzlePieceMark({
  piece,
  image,
  size = 44,
  badge,
  badgeColor = "#07344a",
  dimmed = false,
}: {
  piece: PuzzlePiece;
  image: string | null;
  /** The longer side, in pixels. */
  size?: number;
  badge?: ReactNode;
  badgeColor?: string;
  /** Not open yet: drawn faded. */
  dimmed?: boolean;
}) {
  const clip = useId().replace(/[^a-zA-Z0-9]/g, "");
  const { x, y, w, h } = piece.box;
  const pad = Math.max(w, h) * 0.06;
  const scale = size / (Math.max(w, h) + pad * 2);
  const d = `M${piece.outline.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join("L")}Z`;
  return (
    <View
      style={{
        width: (w + pad * 2) * scale,
        height: (h + pad * 2) * scale,
        opacity: dimmed ? 0.6 : 1,
        shadowColor: "#000",
        shadowOpacity: 0.35,
        shadowRadius: 3,
        shadowOffset: { width: 0, height: 2 },
      }}
    >
      <Svg width="100%" height="100%" viewBox={`${x - pad} ${y - pad} ${w + pad * 2} ${h + pad * 2}`}>
        <Defs>
          <ClipPath id={clip}>
            <Path d={d} />
          </ClipPath>
        </Defs>
        <Path d={d} fill="#f3dfb0" />
        {image && (
          <SvgImage
            href={{ uri: image }}
            width={PUZZLE_WIDTH}
            height={PUZZLE_HEIGHT}
            preserveAspectRatio="xMidYMid slice"
            clipPath={`url(#${clip})`}
          />
        )}
        <Path d={d} fill="none" stroke="white" strokeWidth={Math.max(w, h) * 0.05} strokeLinejoin="round" />
      </Svg>
      {badge !== undefined && (
        <View
          style={{
            position: "absolute",
            left: (piece.centre[0] - x + pad) * scale - 10,
            top: (piece.centre[1] - y + pad) * scale - 10,
            width: 20,
            height: 20,
            borderRadius: 10,
            borderWidth: 2,
            borderColor: "#fff",
            backgroundColor: badgeColor,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {badge}
        </View>
      )}
    </View>
  );
}
