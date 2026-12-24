import { createContext } from "react";

/**
 * True when an AI text button sits inside its text box (a field's `action`, see `Field`), so it
 * draws itself small: one "enhance" wand icon (write on an empty box, rewrite once there is text).
 */
export const AiInBox = createContext(false);
