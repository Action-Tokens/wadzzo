import { createContext } from "react";

/**
 * True when an AI text button sits inside its text box (a field's `action`, see `Field`), so it
 * draws itself small: a "Write with AI" pill on an empty box, a ✦ icon once there is text.
 */
export const AiInBox = createContext(false);
