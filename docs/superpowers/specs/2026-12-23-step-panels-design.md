# Step-by-step panels, clear required boxes, hunt order and media rewards

Approved by the owner on 2026-12-23 ("thats sound good").

## Why

Brands find the floating panels on /pins confusing. Every tab and the Create button show at once,
so it isn't clear what to fill in next or when the work is done. Required boxes look the same as
optional ones. Hunts also need two things: fans should be able to collect spots in any order, and
a reward should be clearly optional and can be a picture, video, audio or 3D file.

## Goals

1. **Steps in every floating panel.** This covers new pin, edit pin, new hotspot, edit hotspot,
   the admin pin and hotspot panels (they use the same frame), and the hunt maker.
   - The top shows "Step 2 of 4 · Look" with a thin progress bar.
   - The bottom shows **Back** and **Next**.
   - The last step shows **Save draft** (where the form has drafts) and the main action
     (**Create pin**, **Create hotspot**, **Create map / Send for review**).
   - **Next** checks only the current step's required boxes. If one is empty, the step stays
     open and the problem shows.
   - Finished steps can be tapped to jump back to them.
2. **Required and optional boxes look different, everywhere a form uses the shared `Field`.**
   That means the floating panels and the full-page forms (events, announcements, posts, store
   items, bounties).
   - A required box has a stronger border and a small "Required" tag beside its label.
   - An optional box has a light border and a grey "(optional)" after its label.
   - A required box that is still empty after Next or Create turns red, with a short message
     under it, and the panel scrolls to the first one.
3. **Hunt spot order.** The Details step offers "Spot order" with two choices:
   **In order (1 → 2 → 3)**, the default, and **Any order**. It is saved on the hunt. The AR
   side already obeys it (`orderLockReason`).
4. **Hunt reward step.** It offers three clear choices:
   - **No reward**, the default;
   - **An item from your store**;
   - **Upload new**: an image, video, audio or 3D file. This creates a Store item through the
     existing item flow (`fan.item.create`, then a wallet signature only when the chain needs
     one, then `confirm`), picks it as the reward, and asks how many fans can claim it.

   The fan gets the reward in their wallet as a collectible, as rewards work today.

## Non-goals

- Steps on the full-page forms. They only get the new box styling and error behaviour.
- New reward kinds that are not Store items (for example "unlock to watch only").
- Changes to how AR shows hunts, beyond honouring the order the brand picks.

## Anti-goals

- Losing typed work when moving between steps. Every step stays mounted, as the tabs do today.
- An edit panel that forces a walk to the last step just to save one changed title.

## Approaches considered

- **One shared step frame (picked).** `FormCardLayout` in `ui/form-page.tsx` already turns
  `cardTabs` into tabs for every pin and hotspot panel. Turning those tabs into steps there
  changes all of them at once. Each form passes a `validateStep(stepId)` (react-hook-form
  `trigger` on that step's fields). The hunt maker uses the same step header and footer parts.
- **Rewrite each panel as its own wizard.** Rejected: six copies of the same logic, and they
  would drift apart.
- **Keep the tabs and only add Next/Back.** Rejected: Create would still show on every tab,
  which is the confusion the owner named.

## Calls made by the builder (owner can override)

- **Edit panels** (edit pin, edit hotspot, a saved hunt) use the same steps, but **Save changes**
  shows on every step, because their boxes are already filled.
- **Required border colour:** the stronger foreground border, not the brand green, so it never
  reads as "selected". Errors are red (destructive).
- **Upload new reward item:** its name comes from the hunt ("<hunt> reward"), and you can change
  it. The short code is made from the name. It is not for sale (price 0). A cover picture is
  asked for only when the file is not an image.
- **Database:** `Hunt.order` already exists with ORDERED | ANY. No migration is needed. The save
  input gains `order`.
