import { createContext, useContext } from "react";

import type { ActingBrand } from "~/ui/form-card";

/**
 * The brand an admin is acting for on Admin › All maps (docs/hunts): its hunts, its items as
 * rewards and its picture for the puzzle pieces. Undefined: the signed-in brand's own.
 */
export const HuntBrandContext = createContext<ActingBrand | undefined>(undefined);
export const useHuntBrand = () => useContext(HuntBrandContext);
