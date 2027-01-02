import * as THREE from "three";

import { cutPuzzle, PUZZLE_HEIGHT, PUZZLE_WIDTH } from "@wadzzo/geo/puzzle";
import { imageOrPlatform } from "@wadzzo/platform/branding";

import type { HuntPiece } from "../hunts";

/** The piece's own colour, kept when its picture can't be loaded. */
const PLAIN = 0xe0b04c;

/** Other sites' pictures come through our own address, so WebGL may use them. */
export const proxied = (url: string) =>
  url.startsWith("data:") ? url : `/api/proxy-image?url=${encodeURIComponent(url)}`;

function loadPicture(url: string, onLoad: (texture: THREE.Texture) => void, onError?: () => void) {
  const loader = new THREE.TextureLoader();
  loader.crossOrigin = "anonymous";
  loader.load(
    proxied(url),
    (texture) => {
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.minFilter = THREE.LinearFilter;
      onLoad(texture);
    },
    undefined,
    onError,
  );
}

/** Shows the middle of a picture in a frame of this shape, as `object-fit: cover` does. */
export function coverCrop(imageAspect: number, frameAspect: number) {
  const x = Math.min(1, frameAspect / imageAspect);
  const y = Math.min(1, imageAspect / frameAspect);
  return { repeat: [x, y] as const, offset: [(1 - x) / 2, (1 - y) / 2] as const };
}

/** The part of a hunt's cover that is this piece, measured from the cover's top left. */
export function piecePart(piece: { count: number; index: number }, imageAspect: number) {
  const { x, y, w, h } = cutPuzzle(piece.count).pieces[piece.index]!.box;
  const { repeat, offset } = coverCrop(imageAspect, PUZZLE_WIDTH / PUZZLE_HEIGHT);
  return {
    repeat: [(repeat[0] * w) / PUZZLE_WIDTH, (repeat[1] * h) / PUZZLE_HEIGHT] as const,
    offset: [
      offset[0] + (repeat[0] * x) / PUZZLE_WIDTH,
      offset[1] + (repeat[1] * y) / PUZZLE_HEIGHT,
    ] as const,
  };
}

/**
 * What a piece shows, the first that loads: its part of the hunt's cover, the brand's picture, the
 * platform's logo.
 */
export function piecePictures(piece: HuntPiece, brandImage: string | null | undefined) {
  const cover = piece.coverImage?.trim();
  const [brand, logo] = [imageOrPlatform(brandImage), imageOrPlatform()];
  return [
    ...(cover ? [{ src: cover, part: true }] : []),
    ...[...new Set([brand, logo])].map((src) => ({ src, part: false })),
  ];
}

/** The piece's shape, its middle at (0, 0, 0): group 0 its two faces, group 1 its edge. */
export function pieceGeometry(
  piece: { count: number; index: number },
  size: number,
  depth: number,
) {
  const cut = cutPuzzle(piece.count).pieces[piece.index]!;
  const [cx, cy] = cut.centre;
  const xs = cut.outline.map(([x]) => x);
  const ys = cut.outline.map(([, y]) => y);
  const scale =
    size / Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));

  // The cut is drawn with y going down; the world's goes up.
  const shape = new THREE.Shape(
    cut.outline.map(([x, y]) => new THREE.Vector2((x - cx) * scale, (cy - y) * scale)),
  );
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelSize: 0.025,
    bevelThickness: 0.03,
    bevelSegments: 2,
    curveSegments: 1,
  });
  geometry.translate(0, 0, -depth / 2);
  // The picture is spread over the whole piece, tabs included.
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox!;
  const width = max.x - min.x;
  const height = max.y - min.y;
  const at = geometry.attributes.position!;
  const uv = new Float32Array(at.count * 2);
  for (let i = 0; i < at.count; i++) {
    uv[i * 2] = (at.getX(i) - min.x) / width;
    uv[i * 2 + 1] = (at.getY(i) - min.y) / height;
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return geometry;
}

/**
 * A hunt's next spot in the camera view (docs/hunts): a puzzle piece in 3D whose face is its part
 * of the hunt's cover (`piecePictures`) (regular drops are coins; a hunt spot never is).
 */
export function createPieceMesh({
  piece,
  brandImage,
  size,
  depth,
}: {
  piece: HuntPiece;
  brandImage: string | null | undefined;
  /** The longest side, in metres. */
  size: number;
  depth: number;
}): THREE.Mesh {
  const geometry = pieceGeometry(piece, size, depth);
  const { min, max } = geometry.boundingBox!;
  const width = max.x - min.x;
  const height = max.y - min.y;
  const face = new THREE.MeshStandardMaterial({
    color: PLAIN,
    roughness: 0.55,
    metalness: 0.05,
    emissive: 0x222222,
    emissiveIntensity: 0.25,
  });
  const edge = new THREE.MeshStandardMaterial({ color: 0xf5e7c4, roughness: 0.7 });
  const mesh = new THREE.Mesh(geometry, [face, edge]);

  const show = ([first, ...rest]: ReturnType<typeof piecePictures>) => {
    if (!first) return;
    loadPicture(
      first.src,
      (texture) => {
        const image = texture.image as { width: number; height: number };
        const aspect = image.width / image.height;
        const { repeat, offset } = first.part
          ? piecePart(piece, aspect)
          : coverCrop(aspect, width / height);
        texture.repeat.set(...repeat);
        // A texture is measured from its foot.
        texture.offset.set(offset[0], 1 - offset[1] - repeat[1]);
        face.map = texture;
        face.color.set(0xffffff);
        face.needsUpdate = true;
      },
      () => show(rest),
    );
  };
  show(piecePictures(piece, brandImage));
  return mesh;
}
