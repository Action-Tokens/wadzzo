/**
 * Readies the canvas ReactVision will draw on so the camera shows through it. The engine takes the
 * context its canvas already has; the one it would make itself is opaque, and the camera's every
 * picture would have to be copied into the scene. Now the phone shows its own video under the pins.
 */
export function seeThrough(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext("webgl2", {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: true,
    stencil: true,
    powerPreference: "high-performance",
  });
  if (!gl) return;
  // The engine mixes colours as if onto an opaque picture and leaves the canvas's own cover wrong,
  // which gives soft edges a bright rim. Cover adds up its own way; light (`ONE`) covers nothing.
  const mix = gl.blendFuncSeparate.bind(gl);
  const cover = (from: number, to: number) =>
    to === gl.ONE
      ? mix(from, to, gl.ZERO, gl.ONE)
      : to === gl.ONE_MINUS_SRC_ALPHA
        ? mix(from, to, gl.ONE, to)
        : mix(from, to, from, to);
  gl.blendFunc = cover;
  gl.blendFuncSeparate = (from, to) => cover(from, to);
}
