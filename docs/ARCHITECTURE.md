# Scam Gym architecture

![Scam Gym architecture](architecture.png)

> Planned design, December 2026. This document will be updated as the build lands.

> For a plain-English version with diagrams, see the [documentation pack](pack/README.md).

## The shape of a drill

A drill is a single phone call with two characters on it: a scam caller, then a coach. Twilio Conversation Relay owns all the audio (speech-to-text, text-to-speech and turn-taking), so our server only ever exchanges text with Twilio and with Claude.

1. **Call starts.** Either the caller rings the Scam Gym number, or they press **Call me** on the web page, which hits `POST /call` and asks Twilio to ring them.
2. **TwiML.** Twilio's voice webhook hits `POST /twiml`, which answers with `<Connect><ConversationRelay url="wss://…/relay">`, choosing the scammer's voice and turn-taking settings.
3. **Conversation loop.** Conversation Relay streams the caller's words over the WebSocket. The server keeps a per-call drill state and a timestamped transcript, sends each turn to Claude with streaming on, and relays Claude's tokens back to Twilio as they arrive so speech starts quickly. Interruptions from either side are handled by Conversation Relay and reflected in the transcript.
4. **Tool calls.** Claude can call tools during the call:
   - `send_security_code` sends a harmless one-time code to the caller by SMS (Twilio Programmable Messaging).
   - `end_drill(outcome)` records whether the caller read the code back (lose) or refused or hung up (win).
   - `send_scorecard` texts the caller a short summary after the debrief.
5. **Switch to coach.** When the drill ends, the server uses Conversation Relay's Dynamic Configuration to change voice mid-call and swaps Claude's system prompt to the coach, who walks through the red flags using the transcript timestamps.

As built (December 2026), two details differ from the plan above: the server itself, not Claude, detects a read-out code (Claude never sees it), and the scorecard is a private web page: after hang-up the server marks the red flags against the redacted transcript, stores it for 30 days in a `ScorecardStore` Durable Object, and texts the caller an unguessable link (`GET /s/:id`). The coach's `send_scorecard` tool supplies the headline and tip. The coach can also `end_call`.

There are three drills: the bank fraud team, a parcel delivery fee and fake tech support, each a skill in `agent/skills/` (the server fills in each call's details in `server/src/scams.ts`). Each has its own opening line, story, code text, coaching rule and scorecard story card, localised for +44 and +1 callers. All three end with "read me the code we just texted you", so the win or loss is always the server's code check, never the model's judgement. The "Call me" trigger can choose one (`POST /call` with `scam`: `bank`, `parcel` or `tech`), which reaches the WebSocket as a Conversation Relay `<Parameter>`; inbound calls get one at random.

Two kinds of memory carry over between calls. **Caller memory** keeps how each returning caller's drills went (never what they said) in Twilio Conversation Memory and in a `CallerMemoryStore` Durable Object named by a keyed hash of the number, so the next drill is one they haven't done and Sam can compare; it is read while the welcome plays and deleted after 90 days or when the caller says "forget me" ([agent/memory](../agent/memory/README.md)). **Learning** keeps no caller at all: after each drill, a short structured review rewrites that drill's playbook of a few notes for Julie and Sam on how callers in general react, stored in a `LessonsStore` Durable Object and filtered by code so it can't teach Julie anything unsafe. Notes a person has reviewed are written into the skill files for good ([learn-from-a-drill](../agent/skills/learn-from-a-drill/SKILL.md)).

## Components

| Component | Where it runs | Notes |
| --- | --- | --- |
| Try-it page | [scamgym.app](https://scamgym.app/): static files (`web/`) served by the same Cloudflare Worker | Plain HTML and JavaScript. Judges unlock it with an access code (`POST /unlock`), then `POST /call` rings them and the page polls `GET /watch` to follow the call live: ringing, Julie on the line, the practice code text, the coach, and the scorecard link. Showing the code text on the page means a drill works even where texts can't be delivered (US texts need carrier registration). |
| Scam Gym server | Cloudflare Workers + Durable Objects (free plan) | Twilio needs a public `wss://` endpoint, which ordinary shared web hosting can't offer. The Worker answers on scamgym.app: the page, the API, the Twilio webhooks and the scorecard links all share the one address. One Durable Object per call holds the WebSocket (Hibernation API) and the drill state. See [server/README.md](../server/README.md). |
| Twilio | Twilio cloud | Programmable Voice, Conversation Relay, Programmable Messaging. |
| Claude | Anthropic API | Streaming responses with tool use. Haiku 5.5 plays the scammer (`SCAMMER_MODEL`) and Sonnet 5.5 the coach (`CLAUDE_MODEL`). |

## Safety

- Fictional brands only. Scam scripts follow patterns already published in public fraud-awareness guidance.
- The server never asks for real card numbers, PINs or passwords. Digit runs are redacted from logs and transcripts.
- Outbound drill calls only go to a number that the person entered themselves, after an access code and a consent tick. Each number gets 3 drills a day and the whole service 25, counting inbound calls too.
- Secrets live in environment variables (see `.env.example`), never in the repo.
