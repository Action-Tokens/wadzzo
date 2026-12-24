# Answer controls in the brand assistant: Stop, Regenerate, Copy

Approved by the owner on 2026-12-24 ("okay").

## Why

The owner wants the controls people know from other AI chats: stop an answer that is going the
wrong way, and ask for a different one.

## What the brand sees

```
  You: make a store item called Test cap
  ┌ Looking up your items…          ┐
  └─────────────── [■ Stop] ────────┘       ← while it answers

  AI: Got it: Test cap, $5. A few questions.
  [⧉ Copy]  [↻ Regenerate]                  ← under the newest answer
```

- **Stop**: while the AI works, the typing box's send button becomes ■ Stop. Pressing it ends
  the answer at once: the answer reads "Stopped." and the brand can type again. Nothing is
  undone or half-done, because the AI only reads and proposes while answering. The AI use
  already counted stays counted.
- **Regenerate**: under the newest answer only, when nothing is running. It asks the AI again
  for the same message of the brand's, without adding the message twice. The new answer
  replaces the old one. Changes the old answer proposed that weren't confirmed are cancelled,
  so two of the same never show. It counts as one AI use, like sending.
- **Copy**: on every AI answer; copies its text and says "Copied".

## Non-goals

- No 👍/👎 (nobody reads the feedback yet), no editing a sent message, no keeping old versions
  of an answer (1/2, 2/2).

## Approaches

1. **Stop flag on the job (chosen).** The job row gets a new status, `CANCELLED` (the status
   column is plain text: no database change). The portal sets it and saves "Stopped." at once;
   the worker checks it before each AI call and each tool step and ends without saving.
   Completing or failing a job never overwrites `CANCELLED`.
2. Stop only in the browser (stop polling, hide the steps). Rejected: the worker keeps running,
   then saves an answer that appears later, after the brand has moved on.
3. A new database column for stop requests. Rejected: needs a migration on the live site for
   what a status already says.

Regenerate: one new portal action that deletes the newest answer, cancels its waiting changes
and queues the same kind of job as sending, for the brand's last message. Rejected alternative:
send the same text again (shows the brand's message twice).

## Rules

- Only someone who may act for the brand, in their own conversation, can stop or regenerate.
- Stop on a job that already finished does nothing; the finished answer shows as usual.
- Regenerate is refused while an answer is running, or when the newest message isn't an answer.
- A small race is accepted: if the worker saves its answer in the same instant as Stop, both
  "Stopped." and the answer may show.

## Left to the builder

Button looks (match the chat's existing small buttons), exact names of functions, test layout.
