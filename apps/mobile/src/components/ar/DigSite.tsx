import { ViroAnimations, ViroGeometry, ViroMaterials, ViroNode, ViroQuad } from "@reactvision/react-viro";
import { memo, type ReactNode, useEffect, useState } from "react";

import { DIG_STROKES } from "~/lib/ar/dig";
import { thumb, useSite, useStrokes } from "~/lib/ar/digging";
import { moveSpade, restingSpade, type Spade, spadePose, spadeRests } from "~/lib/ar/spade";
import { bar, blade, gripArm, lump, type Mesh, rod } from "~/lib/viro/digMeshes";

/**
 * Where a hunt's piece is buried (docs/hunts), in the Viro scene: the marked area, then the shovel in
 * its earth on the real ground, then the piece coming up. Port of the web's `Site` (ar-viro/PinNodes).
 */

const both = { cullMode: "None" } as const;
/** Every AR visit anew: Viro forgets its materials when the view closes (see ArWorld). */
export function registerDigSite() {
  ViroMaterials.createMaterials({
    digSoil: { diffuseTexture: require("../../../assets/ar/soil.png"), lightingModel: "Lambert", ...both },
    digPatch: { diffuseTexture: require("../../../assets/ar/soil-patch.png"), lightingModel: "Lambert", ...both },
    digHole: { diffuseTexture: require("../../../assets/ar/hole.png"), lightingModel: "Constant", ...both },
    digBlade: { diffuseTexture: require("../../../assets/ar/blade.png"), lightingModel: "Blinn", shininess: 0.6, ...both },
    digIron: { diffuseColor: "#8d959c", lightingModel: "Blinn", shininess: 0.6, ...both },
    digWood: { diffuseColor: "#c08a4e", lightingModel: "Lambert", ...both },
    digPaint: { diffuseColor: "#ffb629", lightingModel: "Lambert", ...both },
    digArea: { diffuseTexture: require("../../../assets/ar/area.png"), lightingModel: "Constant", writesToDepthBuffer: false, ...both },
    digBeam: { diffuseTexture: require("../../../assets/ar/beam.png"), lightingModel: "Constant", writesToDepthBuffer: false, ...both },
  });
  ViroAnimations.registerAnimations({
    digPulseOut: { properties: { scaleX: 1.12, scaleY: 1.12, scaleZ: 1.12 }, duration: 800, easing: "EaseInEaseOut" },
    digPulseIn: { properties: { scaleX: 1, scaleY: 1, scaleZ: 1 }, duration: 800, easing: "EaseInEaseOut" },
    digPulse: [["digPulseOut", "digPulseIn"]] as never,
  });
}

type V3 = [number, number, number];
const FLAT: V3 = [-90, 0, 0];
const PULSE = { name: "digPulse", run: true, loop: true } as const;
const BEAM = rod(0.5, 0.6, 0, 9, 32);
const EARTH = lump(4);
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
const STONES = Array.from({ length: 14 }, (_, i) => {
  const turn = (i / 14) * Math.PI * 2 + (i % 3) * 0.08;
  const size = 0.1 + ((i * 7) % 5) * 0.022;
  return { at: [Math.cos(turn) * 0.86, 0.03, Math.sin(turn) * 0.86] as V3, scale: [size, size, size] as V3 };
});

/** Memoised: a shape is sent to the native side once, however often what holds it moves. */
const Shape = memo(function Shape({ mesh, material, order = 0 }: { mesh: Mesh; material: string; order?: number }) {
  const [materials] = useState(() => [material]);
  return (
    <ViroGeometry
      vertices={mesh.vertices}
      normals={mesh.normals}
      texcoords={mesh.texcoords}
      // Element lists, as for the coin (ArWorld).
      triangleIndices={mesh.triangleIndices as never}
      materials={materials}
      {...({ renderingOrder: order } as object)}
    />
  );
});
const Sheet = memo(function Sheet({ size, material, order }: { size: number; material: string; order: number }) {
  const [materials] = useState(() => [material]);
  return <ViroQuad rotation={FLAT} width={size} height={size} materials={materials} {...({ renderingOrder: order } as object)} />;
});

/** The dashed ring with the treasure map's X, lying on the ground. */
const Ring = memo(function Ring({ size }: { size: number }) {
  return (
    <ViroNode animation={PULSE}>
      <Sheet size={size} material="digArea" order={1} />
    </ViroNode>
  );
});

/** The area a piece is buried in, seen from afar: the ring under a light. `under` is the ground, from here. */
export const AreaMark = memo(function AreaMark({ under, onTap }: { under: number; onTap: () => void }) {
  return (
    <ViroNode position={[0, under + 0.02, 0]} onClick={onTap}>
      <Ring size={3.2} />
      <Shape mesh={BEAM} material="digBeam" order={2} />
    </ViroNode>
  );
});

/** The shovel is about this tall, metres. */
const TALL = 1.1;
const EARTH_SIZE = 0.31;
const RISE_S = 0.9;
type Clod = { id: number; at: V3; v: V3; size: number; age: number };
type Motion = { spade: Spade; clods: Clod[]; grown: number; rise: number; made: number };
const start = (strokes: number): Motion => ({ spade: { ...restingSpade(), strokes }, clods: [], grown: 0, rise: 0, made: 0 });

/** Earth in the air: a shovelful to the pile beside the hole, or all round as the piece breaks out. */
function throwEarth(m: Motion, around: boolean): Motion {
  const clods = Array.from({ length: around ? 12 : 8 }, (_, i): Clod => {
    const turn = Math.random() * Math.PI * 2;
    const spread = () => (Math.random() - 0.5) * 0.5;
    const from: V3 = around ? [spread(), 0.2, spread()] : [-0.25 + spread() * 0.6, 1.25 + spread() * 0.6, 0.1];
    const to = around ? [Math.cos(turn) * 1.6, Math.sin(turn) * 1.6] : [-1.5 + spread(), 0.15 + spread()];
    const t = 0.62 * (0.85 + Math.random() * 0.4);
    return {
      id: m.made + i,
      at: from,
      v: [(to[0]! - from[0]) / t, -from[1] / t + 4.9 * t, (to[1]! - from[2]) / t],
      size: 0.05 + Math.random() ** 2 * 0.09,
      age: 0,
    };
  });
  return { ...m, clods: [...m.clods, ...clods].slice(-20), made: m.made + clods.length };
}

function step(m: Motion, strokes: number, dt: number): Motion {
  const dug = strokes >= DIG_STROKES;
  const still =
    m.grown >= 1 && !m.clods.length && !thumb.hand && m.spade.strokes === strokes && spadeRests(m.spade) && (!dug || m.rise >= 1);
  if (still) return m;
  const { spade, threw } = moveSpade(m.spade, { strokes, hand: thumb.hand }, dt);
  let next: Motion = {
    ...m,
    spade,
    grown: Math.min(1, m.grown + dt / 0.5),
    rise: dug ? Math.min(1, m.rise + dt / RISE_S) : 0,
    clods: m.clods.flatMap((c) => {
      const age = c.age + dt;
      if (age > 1.5) return [];
      const vy = c.v[1] - 9.8 * dt;
      const at: V3 = [c.at[0] + c.v[0] * dt, c.at[1] + vy * dt, c.at[2] + c.v[2] * dt];
      const landed = at[1] < 0.05 && vy < 0;
      return [landed ? { ...c, at: [at[0], 0.05, at[2]], v: [0, 0, 0], age } : { ...c, at, v: [c.v[0], vy, c.v[2]], age }];
    }),
  };
  if (threw && !dug) next = throwEarth(next, false);
  if (dug && m.rise === 0) next = throwEarth(next, true);
  return next;
}

const same = (n: number): V3 => [n, n, n];

function Shovel({ strokes, children }: { strokes: number; children: ReactNode }) {
  const [m, setMotion] = useState(() => start(strokes));
  useEffect(() => {
    let before = performance.now();
    let id = requestAnimationFrame(function frame(now) {
      id = requestAnimationFrame(frame);
      const dt = Math.min(0.04, Math.max(0, now - before) / 1000);
      before = now;
      setMotion((was) => step(was, strokes, dt));
    });
    return () => cancelAnimationFrame(id);
  }, [strokes]);

  const { position, rotation } = spadePose(m.spade);
  const d = m.spade.depth;
  const dug = strokes >= DIG_STROKES;
  // Both a little too far, and back.
  const g = m.grown - 1;
  const tall = TALL * Math.max(0.01, 1 + 2.7 * g ** 3 + 1.7 * g ** 2);
  const r = m.rise - 1;
  const out = 1 + 2.3 * r ** 3 + 1.3 * r ** 2;
  return (
    <>
      <ViroNode scale={same(tall)}>
        <ViroNode scale={same(EARTH_SIZE)}>
          <Sheet size={2.7} material="digPatch" order={1} />
          <ViroNode position={[0, 0.03, 0]} scale={same(0.35 + d * 0.65)} visible={d > 0.03}>
            <Sheet size={1.6} material="digHole" order={2} />
            {STONES.map(({ at, scale }, i) => (
              <ViroNode key={i} position={at} scale={scale}>
                <Shape mesh={EARTH} material="digSoil" order={3} />
              </ViroNode>
            ))}
          </ViroNode>
          <ViroNode visible={d < 0.5} scale={[0.95 - d * 0.7, 0.24 * Math.max(0, 1 - d * 2) + 0.01, 0.9 - d * 0.7]}>
            <Shape mesh={EARTH} material="digSoil" order={3} />
          </ViroNode>
          <ViroNode visible={d > 0.12} position={[-1.5, 0, 0.15]} scale={[0.2 + d * 0.42, 0.06 + d * 0.36, 0.2 + d * 0.36]}>
            <Shape mesh={EARTH} material="digSoil" order={3} />
          </ViroNode>
          {m.clods.map((c) => (
            <ViroNode key={c.id} position={c.at} scale={same(c.size * Math.min(1, (1.5 - c.age) / 0.3 + 0.01))}>
              <Shape mesh={EARTH} material="digSoil" order={3} />
            </ViroNode>
          ))}
        </ViroNode>
        <ViroNode position={position} rotation={rotation} visible={!dug}>
          {SPADE.map(([material, mesh], i) => (
            <Shape key={i} mesh={mesh} material={material} order={4} />
          ))}
          <ViroNode visible={m.spade.loaded && m.spade.lift > 0.12} position={[0, 0.17, 0.03]} scale={[0.095, 0.115, 0.06]}>
            <Shape mesh={EARTH} material="digSoil" order={4} />
          </ViroNode>
        </ViroNode>
      </ViroNode>
      {dug && (
        <ViroNode position={[0, 0.05 + 0.8 * out, 0]} scale={same(Math.max(0.02, 0.34 * (0.08 + 0.92 * out)))}>
          {children}
        </ViroNode>
      )}
    </>
  );
}

/** The spot being dug at, once its area is found. `children` is the piece, a metre or so tall times 3. */
export function DigSite({ pinId, children }: { pinId: string; children: ReactNode }) {
  const stage = useSite((s) => (s.pinId === pinId ? s.stage : "find"));
  const place = useSite((s) => s.place);
  const turn = useSite((s) => s.turn);
  const strokes = useStrokes((s) => s.strokes[pinId] ?? 0);
  if (stage === "find" || !place) return null;
  return (
    <ViroNode position={place} rotation={[0, turn, 0]}>
      {stage === "ground" ? (
        <ViroNode position={[0, 0.02, 0]}>
          <Ring size={1.1} />
        </ViroNode>
      ) : (
        <Shovel strokes={strokes}>{children}</Shovel>
      )}
    </ViroNode>
  );
}
