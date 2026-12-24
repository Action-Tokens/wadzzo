# Guided questions in the brand chat (design)

Approved by the owner on 2026-12-24 ("yes" to the design below).

## Why

A portal change from the chat (a store item, a post, the profile, a layer…) arrives as one card
full of form boxes. The owner wants it to feel like a conversation: the chat asks one thing at a
time, says what is allowed ("up to 80 characters", "required"), offers buttons for choices and a
Skip button for optional things.

## What the brand sees

```
 You:  Make a store item called Test cap for 5 dollars
 AI:   Got it: name "Test cap", price $5. A few questions.

 AI:   What's the item's code?
       Required · 1–12 letters or numbers
       [ answer box at the bottom of the chat ]          [Back]

 AI:   Add a short description?
       Optional · up to 500 characters
       [ answer box ]                         [Skip] [Skip the rest]

 AI:   What kind of item is it?
       [Image] [Video] [Music] [3D model]

 AI:   Upload the picture shown in your store
       Required · PNG, JPG, WEBP or GIF
       [Upload]

 AI:   Here's what I'll make:
       Test cap · $5 · TESTCAP · Image · picture
       [✓ Create and sign]  [Change something]  [Cancel]
```

- Only what the brand hasn't said yet is asked; what the AI already filled shows in the summary.
- Answers go in the box at the bottom of the chat (where the typing box is), or by a button or an
  upload. Back goes one question up; optional questions have Skip, and Skip the rest when only
  optional ones are left.
- Each answer is checked as it is given (too long, not a number, below the minimum), in plain
  words, before the next question.
- Nothing changes until the last button, as now. "Change something" lists the answers; tapping
  one asks that question again.
- Every portal change from the chat works this way (catalogue `run_action` proposals). Hunts,
  pins on the map, announcements and events keep their own cards (they need the map or already
  ask little).

## Approaches

1. **The chat asks the questions itself, in the browser** (chosen). The card already knows every
   box's rules (required, length, choices, file type): the browser walks through them. Instant,
   no AI credits per question, the hints are exactly the server's rules.
2. The AI asks each question (`ask_user` per box). A few seconds and some credits per question,
   and the AI can get the limits wrong. Rejected.
3. Keep the card, add hints and Skip buttons to its boxes. Still a form, which is what the owner
   doesn't want. Rejected.

## Rules

- Questions come from the card's boxes (`CardField`): every box except `summary`, in the order
  the function lists them, without the ones the AI's input already fills (a non-empty value).
- Hints: Required/Optional; text: "up to N characters" (and the minimum when there is one);
  numbers: the smallest and largest allowed; choices: buttons; files: the file types.
- Progress lives in the browser for the open chat (lost on reload: the questions start again from
  the AI's values). Nothing is saved until the last button.
- The AI writes one short line with the card ("Got it: … A few questions."), never the questions
  themselves.
- A change with nothing to ask (a delete) goes straight to the summary with its button (red for
  danger).

## Left to the builder

The exact question wording from a box's label, the look of the bubbles, and where the store
lives (a small zustand store like the map pick's).
