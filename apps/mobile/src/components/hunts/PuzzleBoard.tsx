import { useEffect, useId, useMemo, useState } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import Svg, { ClipPath, Defs, G, Image as SvgImage, Path, Rect, Text as SvgText } from "react-native-svg";

import { cutPuzzle, piecePath, PUZZLE_HEIGHT, PUZZLE_WIDTH, type PuzzlePiece } from "~/lib/hunts/puzzle";

/** Room around the picture for the outlines. */
const EDGE = 5;
const VIEW_W = PUZZLE_WIDTH + EDGE * 2;
const VIEW_H = PUZZLE_HEIGHT + EDGE * 2;
const VIEW_BOX = `${-EDGE} ${-EDGE} ${VIEW_W} ${VIEW_H}`;
/** The piece just found flies in this long (the web's 1.1 s). */
const FLY_MS = 1_100;

/**
 * Port of the web's PuzzleBoard (apps/ar/src/components/hunts/PuzzleBoard.tsx): the hunt's cover
 * as a jigsaw, one piece per spot (docs/hunts). Pieces found are in colour, the missing ones faint
 * and the one to find next outlined. `fresh` is a piece just found: it flies in from the middle
 * of the screen and snaps into place.
 */
export function PuzzleBoard({
  cover,
  found,
  current = null,
  fresh = null,
  numbers = false,
  style,
}: {
  cover: string | null;
  /** One per piece, in order. */
  found: boolean[];
  current?: number | null;
  fresh?: number | null;
  /** Number the missing pieces (the big view; the corner is too small). */
  numbers?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const { pieces } = useMemo(() => cutPuzzle(found.length), [found.length]);
  const [width, setWidth] = useState(0);
  const total = found.filter(Boolean).length;
  const freshPiece = fresh !== null && found[fresh] ? pieces[fresh] : undefined;

  return (
    <View
      style={[{ width: "100%", aspectRatio: VIEW_W / VIEW_H }, style]}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessible
      accessibilityRole="image"
      accessibilityLabel={`Puzzle: ${total} of ${found.length} pieces`}
    >
      <Svg width="100%" height="100%" viewBox={VIEW_BOX}>
        <Defs>
          {pieces.map((p) => (
            <ClipPath key={p.index} id={`${id}-${p.index}`}>
              <Path d={piecePath(p)} />
            </ClipPath>
          ))}
        </Defs>
        <Rect width={PUZZLE_WIDTH} height={PUZZLE_HEIGHT} rx={4} fill="#0b1712" fillOpacity={0.72} />
        <Picture cover={cover} opacity={0.16} />
        {pieces.map((p) => (
          <Path key={p.index} d={piecePath(p)} fill="none" stroke="#fff" strokeOpacity={0.35} strokeWidth={1.5} />
        ))}
        {numbers &&
          pieces.map(
            (p) =>
              !found[p.index] && (
                <SvgText
                  key={p.index}
                  x={p.centre[0]}
                  y={p.centre[1] + Math.min(30, p.size * 0.32) * 0.35}
                  textAnchor="middle"
                  fontSize={Math.min(30, p.size * 0.32)}
                  fontWeight="700"
                  fill="#fff"
                  fillOpacity={p.index === current ? 1 : 0.6}
                >
                  {p.index + 1}
                </SvgText>
              ),
          )}
        {pieces.map(
          (p) => found[p.index] && p.index !== freshPiece?.index && <FoundPiece key={p.index} piece={p} clip={`${id}-${p.index}`} cover={cover} />,
        )}
        {current !== null && pieces[current] && !found[current] && (
          <Path d={piecePath(pieces[current])} fill="none" stroke="#ffb629" strokeWidth={6} />
        )}
      </Svg>
      {freshPiece && width > 0 && <FlyingPiece key={freshPiece.index} piece={freshPiece} cover={cover} width={width} />}
    </View>
  );
}

function Picture({ cover, opacity = 1 }: { cover: string | null; opacity?: number }) {
  return cover ? (
    <SvgImage href={{ uri: cover }} width={PUZZLE_WIDTH} height={PUZZLE_HEIGHT} preserveAspectRatio="xMidYMid slice" opacity={opacity} />
  ) : (
    <Rect width={PUZZLE_WIDTH} height={PUZZLE_HEIGHT} fill="#e0b04c" opacity={opacity} />
  );
}

function FoundPiece({ piece, clip, cover }: { piece: PuzzlePiece; clip: string; cover: string | null }) {
  return (
    <G>
      <G clipPath={`url(#${clip})`}>
        <Picture cover={cover} />
      </G>
      <Path d={piecePath(piece)} fill="none" stroke="#fff" strokeOpacity={0.7} strokeWidth={2} />
    </G>
  );
}

/** The piece just found, drawn over the board on its own so it can fly in (from up and left). */
function FlyingPiece({ piece, cover, width }: { piece: PuzzlePiece; cover: string | null; width: number }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withTiming(1, { duration: FLY_MS, easing: Easing.bezier(0.2, 0.7, 0.2, 1) });
  }, [t]);
  // The web's start, in board widths: x -520 and y -900 of a 410-wide picture, 4 times as big.
  const unit = width / VIEW_W;
  const moving = useAnimatedStyle(() => {
    const u = 1 - t.value;
    return {
      opacity: t.value,
      transform: [
        { translateX: -520 * unit * u },
        { translateY: -900 * unit * u },
        { scale: 1 + 3 * u },
        { rotate: `${-25 * u}deg` },
      ],
    };
  });
  const [cx, cy] = piece.centre;
  // Turned and grown about the piece's own middle, as on the web.
  const origin = { left: (cx + EDGE) * unit, top: (cy + EDGE) * unit };
  return (
    <Animated.View
      pointerEvents="none"
      style={[{ position: "absolute", width: width * 2, height: width * 2, left: origin.left - width, top: origin.top - width }, moving]}
    >
      <Svg
        width={width}
        height={(width * VIEW_H) / VIEW_W}
        viewBox={VIEW_BOX}
        style={{ position: "absolute", left: width - origin.left, top: width - origin.top }}
      >
        <Defs>
          <ClipPath id={`${id}-f`}>
            <Path d={piecePath(piece)} />
          </ClipPath>
        </Defs>
        <FoundPiece piece={piece} clip={`${id}-f`} cover={cover} />
      </Svg>
    </Animated.View>
  );
}
