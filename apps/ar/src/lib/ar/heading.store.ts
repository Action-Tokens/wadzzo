import { useSyncExternalStore } from "react";

/**
 * Which way the camera faces, for the few things that turn with it (radar, compass, arrows). It
 * changes with nearly every frame of turning: as state of the AR screen it drew all of that again.
 */
export class HeadingStore {
  private now = 0;
  private listeners = new Set<() => void>();
  listen = (heard: () => void) => {
    this.listeners.add(heard);
    return () => this.listeners.delete(heard);
  };
  read = () => this.now;
  /** Degrees. In half degrees: finer can't be seen. */
  set(degrees: number) {
    const next = Math.round(degrees * 2) / 2;
    if (next === this.now) return;
    this.now = next;
    for (const heard of this.listeners) heard();
  }
}

/** Draws only its children again as the camera turns. */
export function Turning({
  heading,
  children,
}: {
  heading: HeadingStore;
  children: (degrees: number) => React.ReactNode;
}) {
  return children(useSyncExternalStore(heading.listen, heading.read, () => 0));
}
