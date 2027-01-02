import { pinStatus } from "@wadzzo/ar-core/ar/rarity";
import { imageOrPlatform } from "@wadzzo/platform/branding";
import { memo, useEffect, useMemo } from "react";

import { Painted } from "~/components/ar-viro/Painted";
import { ViroGeometry, ViroMaterials, ViroNode, ViroQuad } from "~/lib/ar/viro";
import { CLODS, Painting, type ViroBody } from "~/lib/ar/viro/body";
import {
  bar,
  blade,
  disc,
  gripArm,
  lump,
  type Mesh,
  pieceMeshes,
  rod,
  sheetOf,
} from "~/lib/ar/viro/meshes";
import { PIN_RADIUS_M, PIN_THICKNESS_M } from "~/lib/ar/webgl/ArPinObject3D";
import { beamPicture, crossPicture } from "~/lib/ar/webgl/areaMark";
import { drawTag, TAG_H, TAG_W } from "~/lib/ar/webgl/digSite";
import { coverCrop, piecePart, piecePictures, proxied } from "~/lib/ar/webgl/puzzlePiece";
import { RARITY_HSL } from "~/lib/ar/webgl/rarityColor";
import type { ArPin } from "@wadzzo/ar-core/ar/types";
import type { HuntPiece } from "~/lib/ar/hunts";

const both = { cullMode: "None" } as const;
const soil = (name: string) => ({
  diffuseTexture: { uri: `/images/ar/${name}.png` },
  lightingModel: "Lambert" as const,
  ...both,
});
ViroMaterials.createMaterials({
  digSoil: soil("soil"),
  digPatch: soil("soil-patch"),
  digHole: { ...soil("hole"), lightingModel: "Constant" },
  digBlade: { ...soil("blade"), lightingModel: "Blinn", shininess: 0.6 },
  digIron: { diffuseColor: "#8d959c", lightingModel: "Blinn", shininess: 0.6, ...both },
  digWood: { diffuseColor: "#c08a4e", lightingModel: "Lambert", ...both },
  digPaint: { diffuseColor: "#ffb629", lightingModel: "Lambert", ...both },
  pieceEdge: { diffuseColor: "#f5e7c4", lightingModel: "Lambert", ...both },
  areaPulse: { diffuseColor: "#ffb629", lightingModel: "Constant", ...both },
});

/** Colours as the engine reads them: it knows no `hsl()`. */
function hex([h, s, l]: readonly [number, number, number], active: boolean) {
  const [sat, light] = active ? [s, l] : [s * 0.25, Math.min(l, 0.32)];
  const a = sat * Math.min(light, 1 - light);
  const part = (n: number) => {
    const k = (n + h / 30) % 12;
    const c = light - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${part(0)}${part(8)}${part(4)}`;
}
for (const [rarity, colour] of Object.entries(RARITY_HSL))
  ViroMaterials.createMaterials({
    [`rim_${rarity}`]: { diffuseColor: hex(colour, true), lightingModel: "Lambert", ...both },
    [`rim_${rarity}_off`]: { diffuseColor: hex(colour, false), lightingModel: "Lambert", ...both },
  });

const HALF = PIN_THICKNESS_M / 2;
const RIM = rod(PIN_RADIUS_M, PIN_RADIUS_M, -HALF, HALF, 48);
const FACES = [disc(PIN_RADIUS_M, 1, HALF), disc(PIN_RADIUS_M, -1, -HALF)] as const;
const EARTH_LUMP = lump(4);
const BEAM = rod(0.3, 0.36, 0, 1, 32);
const FLAT_AREA = sheetOf(1);
const PULSE = rod(0.44, 0.48, 0, 0.0001, 48);
const SPADE: readonly (readonly [string, Mesh])[] = [
  ["digBlade", blade()],
  ["digIron", bar(0.009, 0.1, 0.328)],
  ["digIron", rod(0.034, 0.021, 0.285, 0.455)],
  ["digWood", rod(0.02, 0.0175, 0.4, 0.9)],
  ["digPaint", rod(0.021, 0.023, 0.85, 0.9)],
  ["digPaint", gripArm(1)],
  ["digPaint", gripArm(-1)],
  ["digWood", bar(0.0165, 0.08, 0.985)],
];
const FLAT: [number, number, number] = [-90, 0, 0];
const STONES = Array.from({ length: 14 }, (_, i) => {
  const turn = (i / 14) * Math.PI * 2 + (i % 3) * 0.08;
  const size = 0.1 + ((i * 7) % 5) * 0.022;
  return { at: [Math.cos(turn) * 0.86, 0.03, Math.sin(turn) * 0.86] as const, size };
});

const Shape = ({ mesh, material }: { mesh: Mesh; material: string }) => (
  <ViroGeometry {...(mesh as object)} materials={[material]} />
);

/**
 * Paints the brand's picture for a coin, or a hunt piece's (`piecePictures`); the brand's initials
 * until it is there, and if it never is. Returns how to stop.
 */
function paintPicture(painting: Painting, pin: ArPin, dim: boolean, piece: HuntPiece | null) {
  let left = false;
  const { width: w, height: h } = painting.canvas;
  const base = hex(RARITY_HSL[pin.rarity], !dim);
  painting.paint((c) => {
    c.fillStyle = base;
    c.fillRect(0, 0, w, h);
    c.fillStyle = "#fff";
    c.font = `bold ${h * 0.37}px system-ui`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    const initials = pin.brandName.split(/\s+/).filter(Boolean).slice(0, 2);
    c.fillText(initials.map((word) => word[0]?.toUpperCase()).join("") || "?", w / 2, h / 2);
  });
  const show = ([first, ...rest]: { src: string; part: boolean }[]) => {
    if (!first || left) return;
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      if (left) return;
      const shape = img.width / img.height;
      const { repeat, offset } =
        first.part && piece ? piecePart(piece, shape) : coverCrop(shape, w / h);
      painting.paint((c) => {
        // Behind a see-through logo: dark, as a coin's face is.
        c.fillStyle = "#0b0f0d";
        c.fillRect(0, 0, w, h);
        const [iw, ih] = [img.width, img.height];
        c.drawImage(
          img,
          offset[0] * iw,
          offset[1] * ih,
          repeat[0] * iw,
          repeat[1] * ih,
          0,
          0,
          w,
          h,
        );
      });
    };
    img.onerror = () => show(rest);
    img.src = first.src === imageOrPlatform() ? first.src : proxied(first.src);
  };
  show(
    piece
      ? piecePictures(piece, pin.brandImageUrl)
      : [imageOrPlatform(pin.brandImageUrl), imageOrPlatform()].map((src) => ({
          src,
          part: false,
        })),
  );
  return () => {
    left = true;
  };
}

type Face = { painting: Painting; users: number; stop: (() => void) | null };
/** One picture for all coins that look the same: a brand can have a hundred pins around. */
const faces = new Map<string, Face>();

/** One more coin shows it: the first has it painted, the last to go stops that. */
function wearFace(key: string, face: Face, pin: ArPin, dim: boolean) {
  faces.set(key, face);
  if (face.users++ === 0) face.stop = paintPicture(face.painting, pin, dim, null);
  return () => {
    if (--face.users > 0) return;
    face.stop?.();
    faces.delete(key);
  };
}

function useFace(pin: ArPin, dim: boolean) {
  const key = JSON.stringify([pin.brandImageUrl, pin.brandName, pin.rarity, dim]);
  const face = useMemo(() => {
    const made = faces.get(key) ?? { painting: new Painting(512, 512), users: 0, stop: null };
    faces.set(key, made);
    return made;
  }, [key]);
  useEffect(
    () => wearFace(key, face, pin, dim),
    // The key holds all of the pin that is painted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key, face],
  );
  return face.painting;
}

function CoinShape({ pin }: { pin: ArPin }) {
  const active = pinStatus(pin) === "collectible";
  const face = useFace(pin, !active);
  return (
    <>
      <ViroNode rotation={[90, 0, 0]}>
        <Shape mesh={RIM} material={`rim_${pin.rarity}${active ? "" : "_off"}`} />
      </ViroNode>
      <Painted painting={face} mesh={FACES[0]} />
      <Painted painting={face} mesh={FACES[1]} />
    </>
  );
}

function PieceShape({ body }: { body: ViroBody }) {
  const { face, edge, aspect } = pieceMeshes(body.piece!);
  const picture = useMemo(() => new Painting(768, Math.round(768 / aspect)), [aspect]);
  useEffect(() => paintPicture(picture, body.getPin(), false, body.piece), [picture, body]);
  return (
    <>
      <Shape mesh={edge} material="pieceEdge" />
      <Painted painting={picture} mesh={face} />
    </>
  );
}

function still(width: number, height: number, picture: () => HTMLCanvasElement) {
  const painting = new Painting(width, height);
  painting.paint((c) => c.drawImage(picture(), 0, 0));
  return painting;
}

/** The marked area, then the shovel in its earth (docs/hunts). `ViroBody` moves every part. */
function Site({ body }: { body: ViroBody }) {
  const [cross, light, tag] = useMemo(() => {
    const words = new Painting(TAG_W, TAG_H);
    words.paint(drawTag);
    return [still(512, 512, crossPicture), still(4, 128, beamPicture), words] as const;
  }, []);
  return (
    <>
      <ViroNode onNodeHandle={body.part("mark")}>
        <Painted painting={cross} mesh={FLAT_AREA} onNodeHandle={body.part("area")} order={1} />
        <ViroNode onNodeHandle={body.part("pulse")}>
          <Shape mesh={PULSE} material="areaPulse" />
        </ViroNode>
      </ViroNode>
      <Painted painting={light} mesh={BEAM} onNodeHandle={body.part("beam")} order={2} glows />
      <Painted painting={body.label!} onNodeHandle={body.part("label")} order={10} overAll />

      {/* Outside the site, which turns: what faces the viewer comes out skewed under it. */}
      <Painted painting={tag} onNodeHandle={body.part("tag")} order={11} overAll />
      <ViroNode onNodeHandle={body.part("site")} visible={false}>
        <ViroNode onNodeHandle={body.part("ground")}>
          <ViroQuad rotation={FLAT} width={2.7} height={2.7} materials={["digPatch"]} />
          <ViroNode onNodeHandle={body.part("hole")} position={[0, 0.03, 0]}>
            <ViroQuad rotation={FLAT} width={1.6} height={1.6} materials={["digHole"]} />
            {STONES.map(({ at, size }, i) => (
              <ViroNode key={i} position={[...at]} scale={[size, size, size]}>
                <Shape mesh={EARTH_LUMP} material="digSoil" />
              </ViroNode>
            ))}
          </ViroNode>
          <ViroNode onNodeHandle={body.part("mound")}>
            <Shape mesh={EARTH_LUMP} material="digSoil" />
          </ViroNode>
          <ViroNode onNodeHandle={body.part("pile")} position={[-1.5, 0, 0.15]}>
            <Shape mesh={EARTH_LUMP} material="digSoil" />
          </ViroNode>
          {Array.from({ length: CLODS }, (_, i) => (
            <ViroNode key={i} onNodeHandle={body.part(`clod${i}`)}>
              <Shape mesh={EARTH_LUMP} material="digSoil" />
            </ViroNode>
          ))}
        </ViroNode>
        <ViroNode onNodeHandle={body.part("spade")}>
          {SPADE.map(([material, mesh], i) => (
            <Shape key={i} mesh={mesh} material={material} />
          ))}
          <ViroNode
            onNodeHandle={body.part("load")}
            position={[0, 0.17, 0.03]}
            scale={[0.095, 0.115, 0.06]}
          >
            <Shape mesh={EARTH_LUMP} material="digSoil" />
          </ViroNode>
        </ViroNode>
      </ViroNode>
    </>
  );
}

/** One pin: a coin or a hunt's piece with its card, or the place where a piece is buried. */
export const PinNodes = memo(function PinNodes({ body }: { body: ViroBody }) {
  return (
    <ViroNode onNodeHandle={body.part("pin")}>
      <ViroNode onNodeHandle={body.part("body")} visible={!body.buried}>
        {body.piece ? <PieceShape body={body} /> : <CoinShape pin={body.getPin()} />}
      </ViroNode>
      {body.card && (
        <Painted painting={body.card} onNodeHandle={body.part("card")} order={10} overAll />
      )}
      {body.buried && <Site body={body} />}
    </ViroNode>
  );
});
