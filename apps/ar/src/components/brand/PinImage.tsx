import { useState } from "react";

import { imageOrPlatform } from "@wadzzo/platform/branding";

/**
 * A pin's picture. The server already falls back (pin → brand → platform), but a
 * URL it sent can still be empty or dead, so this swaps to the platform's mark
 * instead of showing the browser's broken-image glyph.
 */
export function PinImage({
  src,
  alt = "",
  className,
  loading,
  onLoad,
}: {
  src: string | null | undefined;
  alt?: string;
  className?: string;
  loading?: "lazy" | "eager";
  onLoad?: () => void;
}) {
  // Remember which URL failed, so a recycled component given a new picture gets a fresh chance.
  const [failedSrc, setFailedSrc] = useState<string | null | undefined>();
  const failed = failedSrc === src;

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={failed ? imageOrPlatform() : imageOrPlatform(src)}
      alt={alt}
      className={className}
      loading={loading}
      onLoad={onLoad}
      onError={() => setFailedSrc(src)}
    />
  );
}
