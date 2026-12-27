import type { ReactNode } from "react";

/**
 * Clear from the very first paint, so the app's AR camera shows through. Waiting for the page's
 * script would show this site's own background first: a white screen on a phone in light mode.
 */
export default function PlayLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <style href="play-clear" precedence="high">
        {"html,body{background:transparent!important}"}
      </style>
      {children}
    </>
  );
}
