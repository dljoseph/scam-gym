# Memory

What Scam Gym keeps, for how long, and why. Nothing here is personal data: this folder describes memory, it never holds a caller's details, and Git ignores anything a script copies into it.

## During a call

Each call has its own short-lived state (the drill's story, the transcript so far, whether the code was sent) in a Durable Object named after the call. It is deleted the moment the call ends.

## After a call

- **The scorecard page.** The headline, red flags, tip and the drill's transcript, with spoken and written digits hidden, stored under a random 22-character link that is texted to the caller. It deletes itself after 30 days (`SCORECARD_DAYS`).
- **The try-it page's live view** (calls placed from the page only): the drill's stage, the practice text and the scorecard link, kept for two hours so the person who placed the call can follow it.
- **Logs.** Cloudflare keeps the server's logs for a few days. Caller speech in them has digits hidden.

No phone number is kept after a call ends.

## Learning

Each skill in `../skills/` ends with a "Lessons" section. Lessons are written in plain language, newest first, and change how the drills and debriefs are run. They never hold anything about an individual caller, and they can't loosen the rules in `../identity/scam-gym.md`.
