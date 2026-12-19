# Memory

What Scam Gym keeps, for how long, and why. This folder describes memory: it never holds a caller's details.

## During a call

Each call has its own short-lived state (the drill's story, the transcript so far, whether the code was sent) in a Durable Object named after the call. It is deleted the moment the call ends.

## Returning callers

So that practice gets harder and more useful each time, Scam Gym remembers how a caller's drills went:

| Kept | Not kept |
|---|---|
| Which drill (bank, parcel or tech support) and when | Recordings or transcripts |
| How it ended (gave the code, refused, hung up, stopped) | Anything the caller said, word for word |
| Up to three good moves and, if they gave the code away, up to three red flags they missed, a few words each, with any digits removed | Names, addresses or any other personal details |
| How many drills they've done (the details of the latest six) | |

How it is used:

- **The next drill** is one they haven't faced yet, or the one they did longest ago, unless they choose one.
- **Julie** is told what they did last time, so she can be a tougher opponent. In character she is still a stranger: she never lets on that she knows them.
- **Sam** welcomes them back and compares this drill with their last.
- How it is worded for Julie and Sam is in [`caller-notes.md`](caller-notes.md).

Where it is kept: in Twilio Conversation Memory (a profile found by the caller's phone number) and in Scam Gym's own store on Cloudflare, where the record is named by a keyed hash of the number, so the number itself isn't stored there. Both are read at the start of a call while the welcome plays; if neither answers in time, the drill simply starts fresh.

How long: 90 days after the caller's latest drill (`MEMORY_DAYS`), then it is deleted.

Forgetting: Sam tells every caller about this during the debrief. Saying "forget me" to Sam deletes it from both places at once (the `forget_me` tool), and that call isn't remembered either.

## After a call

- **The scorecard page.** The headline, red flags, tip and the drill's transcript, with spoken and written digits hidden, under a random 22-character link that is texted to the caller. It holds no phone number and deletes itself after 30 days (`SCORECARD_DAYS`).
- **The try-it page's live view** (calls placed from the page only): the drill's stage, the practice text and the scorecard link, kept for two hours so the person who placed the call can follow it.
- **Logs.** Cloudflare keeps the server's logs for a few days. Caller speech in them has digits hidden, and memory events never include the number.

## Learning

Each skill in `../skills/` ends with a "Lessons" section. Lessons are written in plain language, newest first, and change how the drills and debriefs are run. They never hold anything about an individual caller, and they can't loosen the rules in `../identity/scam-gym.md`.
