import type * as THREE from "three";

import { COLOR, ease, v3 } from "./kit";
import type { GameContext } from "./types";

/** The end of every won game: the pin comes forward to the fan, big and facing them, then it counts. */
export function present(ctx: GameContext, to: THREE.Vector3, size = 1.3) {
  const { medal } = ctx;
  const from = medal.position.clone();
  const small = medal.scale.x;
  const turn = medal.rotation.clone();
  ctx.particles.emit(from.clone().add(v3(0, 0, 0.4)), {
    count: 60,
    color: COLOR.lime,
    gravity: 5,
    size: 0.06,
  });
  ctx.sound.whoosh();
  ctx.tween(
    1,
    (t) => {
      const k = ease.inOut(t);
      medal.position.lerpVectors(from, to, k);
      medal.scale.setScalar(small + (size - small) * k);
      medal.rotation.set(
        turn.x * (1 - k),
        turn.y * (1 - k) + Math.sin(t * Math.PI) * 1.2,
        turn.z * (1 - k),
      );
    },
    ctx.win,
  );
}
