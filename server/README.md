# Scam Gym call server

The real-time part of Scam Gym: a [Cloudflare Worker](https://developers.cloudflare.com/workers/) with one [Durable Object](https://developers.cloudflare.com/durable-objects/) per phone call. Twilio Conversation Relay handles speech-to-text, text-to-speech and turn-taking; this server swaps text with Twilio over a WebSocket and with Claude over the streaming Messages API.

It started as a port of Twilio's Anthropic Conversation Relay starter ([pkamp3/cr-anthropic-demo](https://github.com/pkamp3/cr-anthropic-demo), MIT, branch `step4-tool-calling`) from Fastify to Workers, and has since grown the drill logic.

What Julie and Sam say, the drills and the tools aren't in this folder: they are Markdown files in [`../agent/`](../agent/README.md), bundled at build time (the `rules` entry in `wrangler.jsonc`) and read by `src/agent.ts`. `src/prompts.ts` and `src/scams.ts` only fill in each call's details. To change the characters, edit those files and run `npm test`.

## Routes

| Route | Who calls it | What it does |
| --- | --- | --- |
| `POST /twiml` | Twilio voice webhook, and the TwiML App's Voice URL | Checks `X-Twilio-Signature`, then answers with `<Connect><ConversationRelay>`: en-GB, ElevenLabs voice, Deepgram, turn detection, `ignoreBackchannel`, and a safety intro as the welcome greeting. A call from `client:web_…` is a browser drill: it must come from our TwiML App and account, and each access token starts one drill. |
| `GET /relay` | Conversation Relay | WebSocket. The URL carries a signed, call-bound token (30 minutes), so nobody else can open a socket and spend Claude tokens. Handed to the call's Durable Object. |
| `POST /unlock` | The try-it page | Checks a judge's access code (`{"code": "..."}`) and answers with the drill number and limits. |
| `POST /call` | "Call me" button | Twilio rings the visitor. Needs `code` (an access code), `consent: true` and `to` (E.164, on the allow list of country prefixes `+1,+44`); optional `scam`. 3 drills per number and 25 per day, shared with inbound calls. CORS for the origins in `ALLOWED_ORIGINS`. Answers with a `watch` token. |
| `POST /browser-call` | "Call in this browser" | A drill from the browser (`src/browser.ts`). Needs `code` and `consent: true`; optional `browser` (the page's 32-hex browser ID), `scam`, `region` (`GB` or `US`). Answers with a Twilio access token (5 minutes) that can place one call to the TwiML App, and a `watch` token. The drill is counted when Twilio asks `/twiml` for it, against the same per-day limits as a phone number. Off (503) until `TWILIO_TWIML_APP_SID`, `TWILIO_API_KEY_SID` and `TWILIO_API_KEY_SECRET` are set. |
| `GET /watch?w=` | The try-it page | The call's live progress: `calling`, `ringing`, `answered`, `scam`, `code` (with the practice code text, for testers whose texts don't arrive), `coach`, `ended` (with the scorecard link) or `missed`. Only the page that placed the call has the token; it expires 2 hours after the call. |
| `POST /call-events` | Twilio status callbacks | Ringing, answered, completed, busy, no answer. Signature checked. |
| `POST /test-sms` | You, before a test call | Texts one fixed message (`{"to": "+44...", "code": "..."}`) to check texts arrive. Same gate as `/call`, 2 texts per number per day. |
| `GET /s/:id` | The caller, from the end-of-call text | The call's scorecard page: outcome, the redacted drill as a timeline with red flags and good moves marked, and tips. The id is 128 random bits, so the link can't be guessed; no login. `noindex`, `no-store`, a strict CSP, and 404 once it expires. |
| `POST /lessons` | You, or a judge | Each drill's playbook (what Scam Gym has learned from recent drills) and its reviewed lessons. Same access code gate. `npm run lessons:pull` prints them ready to review. |
| `GET /health` | You | Liveness check. |
| `GET /`, `/img/*` | Visitors | The try-it page in `../web`, served as static files without running the Worker. |

## How a call flows

1. **Setup.** The Durable Object (named by `CallSid`) accepts the socket with the Hibernation API. On Conversation Relay's `setup` message it switches the voice to the scammer (Dynamic Configuration `config` message) and speaks a scripted opening line straight away, so there's no model round trip before the first words.
2. **Scam phase.** Each caller turn goes to Claude with streaming on; text deltas go to Twilio as `{"type":"text","token":…,"last":false}` the moment they arrive. Claude has two tools:
   - `send_security_code` texts the caller a six-digit code. **Claude never sees the code.**
   - `end_drill(outcome)` ends the drill when the caller refuses (a win) or asks to stop. One tool call per reply, and a refusal isn't accepted straight away: Julie has to keep pushing for `REFUSAL_TURNS` caller turns after the code text (three by default), so the caller gets to practise holding firm. "Stop" and distress still end the drill at once.
3. **Code check.** The server, not Claude, decides whether the caller read the code out: it turns their words into digits ("four eight double two…") and looks for four or more digits of the code in order. That's deterministic and can't be talked around.
4. **Coach phase.** On any ending, the server switches voice to the coach, plays a scripted handover line while Claude starts the debrief, and gives the coach the timestamped transcript (digits redacted). The coach can `send_scorecard` (it saves the coach's headline and tip for the scorecard) and `end_call`.
5. **Hang-up.** If the caller hangs up mid-drill they win. The server then asks the scammer's model (non-streaming, structured JSON) to mark the red flags and good moves against moments in the redacted transcript, stores a scorecard in its own `ScorecardStore` Durable Object, and texts the caller a link to it. If the analysis fails the page still works, without the marked moments; if storing fails, a plain-text scorecard is texted instead. Then the call's Durable Object deletes everything it stored about the call.

The scorecard holds no phone number, digits in the transcript are redacted (written and spoken), and its Durable Object deletes itself with an alarm after `SCORECARD_DAYS`.

Interruptions: Conversation Relay's `interrupt` message cancels the reply in flight. The next request tells Claude what the caller actually heard, as a note on the caller's next turn, so the conversation history stays append-only (which Claude Sonnet 5.5 requires for its thinking blocks).

Limits: 14 caller turns in the scam phase, 10 minutes per call (a Durable Object alarm ends the session), and `TimeLimit` on outbound calls.

## Claude settings

- Models: the scammer uses `SCAMMER_MODEL` (`claude-haiku-5-5` in `wrangler.jsonc`), because her replies must start fastest; the coach uses `CLAUDE_MODEL` (`claude-sonnet-5-5`). For Sonnet 5.5 the server sends `thinking: {type: "between_tools"}` (thinking off) and `effort: "low"` for speed, with server-side fallback (`fallbacks: "default"`); for Haiku 5.5, thinking off. Opus 5.5 is handled too.
- If the scammer's reply hasn't started after `FILLER_AFTER_MS` (1,000 ms), she says a short "Okay." or "Right." first, as a call-centre agent would, and a matching "Okay," at the start of the reply is dropped. `turn.done` logs `firstTokenMs`, the model, any filler, and cache read and write tokens for each turn.
- Prompt caching on the system prompt and the growing conversation.
- A refusal in the scam phase ends the drill gracefully and hands over to the coach, after Julie has pushed back a couple of times.

## Cloudflare free plan

Everything here fits the Workers Free plan: SQLite-backed Durable Objects, WebSocket Hibernation, and well under the daily quotas (about 28 hours of Durable Object time and 100,000 requests a day).

The tight limit is CPU: 10 ms per invocation, and each WebSocket message is its own invocation. Measured with `npm run cpu` (the real engine and SDK in Node's V8, against pre-rendered Claude streams):

| Message | Median | p95 | Worst, cold isolate |
| --- | ---: | ---: | ---: |
| `setup` (includes the warm-up below) | 0.02 ms | 0.5 ms | 7.6 ms |
| caller turn, plain reply | 0.5 ms | 1.9 ms | 4.8 ms |
| caller turn with a tool call | 0.8 ms | 3.1 ms | 6.5 ms |
| code read out, coach handover | 0.5 ms | 3.6 ms | 4.9 ms |
| `interrupt` | 0.05 ms | 0.14 ms | 0.8 ms |

Without help, the first streamed reply on a fresh isolate cost about 10 ms while V8 compiled the SDK's stream parser. So during `setup`, which arrives while the welcome greeting is playing and has nothing else to do, the server runs a canned in-memory response through the same SDK path (`src/warmup.ts`). Waiting on Claude or Twilio doesn't count as CPU.

These are estimates from Node. Once deployed, check real numbers in **Workers & Pages > scam-gym > Observability**, where each invocation logs `cpuTime`. Only if calls regularly hit `exceededCpu` (error 1102) is Workers Paid ($5 a month, 30 s CPU) worth it.

## Run it locally

```bash
cd server
npm install
cp .dev.vars.example .dev.vars   # fill in real keys; .dev.vars is git-ignored
npm run dev                      # http://localhost:8787
```

Tests use mocks only: no calls, texts or Claude tokens.

```bash
npm test           # unit tests (Vitest)
npm run e2e        # whole drill through the real Workers runtime (wrangler dev), with mock Claude and Twilio
npm run cpu        # CPU estimate per message
npm run typecheck
```

## Deploy

1. **Cloudflare (free).** Either connect the repo in the dashboard (**Workers & Pages > Create > Import a repository**, root directory `server`), or from a laptop: `npx wrangler login && npx wrangler deploy`. The Worker is called `scam-gym` and is served at `https://scam-gym.<your-subdomain>.workers.dev`. It serves the try-it page in `../web` as well (the `assets` entry in `wrangler.jsonc`), so the page and its API share one address. Ours is `https://scamgym.app`, a custom domain attached to the Worker in the dashboard (**Settings > Domains & Routes**); the workers.dev address keeps working beside it.
2. **Secrets.** `npx wrangler secret put ANTHROPIC_API_KEY`, then `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `ACCESS_CODES` and, to remember returning callers, `CALLER_MEMORY_KEY` (or **Settings > Variables and Secrets** in the dashboard). Never commit them. `ACCESS_CODES` is a comma-separated list of codes for the try-it page (at least 8 letters or digits each; case, spaces and dashes are ignored). Optionally, `TESTER_CODES` holds codes for your own testing: they unlock the page too, and their drills skip the per-number and per-browser limits (the daily total still applies). While both are unset, "Call me" and the test text are switched off, so deleting them is the kill switch. Inbound calls to the number keep working, within the daily limits.
3. **Settings.** Set `TWILIO_PHONE_NUMBER` in `wrangler.jsonc` (or the dashboard) to the drill number, and `PUBLIC_BASE_URL` to your Worker's address. The other `vars` have sensible defaults.
4. **Twilio.** Upgrade the account (Conversation Relay isn't on trial accounts) and accept the Predictive and Generative AI/ML Features Addendum in the Twilio Console's Voice settings. Buy a number for the drill and set its **A call comes in** webhook to `https://scam-gym.<your-subdomain>.workers.dev/twiml` (HTTP POST).
5. **Calls in the browser (optional).** In the same Twilio account: create a TwiML App (Voice > TwiML Apps) whose Voice Request URL is `https://<your address>/twiml` (HTTP POST), and put its `AP...` SID in `TWILIO_TWIML_APP_SID`. Create a Standard API key (Account > API keys) and set `TWILIO_API_KEY_SID` and `TWILIO_API_KEY_SECRET` as secrets. The key signs the browser's access tokens, and Twilio Conversation Memory uses it too.
6. Ring the number.

## Settings (`wrangler.jsonc` vars)

| Name | Default | Notes |
| --- | --- | --- |
| `TWILIO_PHONE_NUMBER` | `+17792047816` | The drill number, E.164. Places calls, and texts US (+1) numbers. |
| `TWILIO_TWIML_APP_SID` | Scam Gym's TwiML App | The TwiML App the browser's calls go to (its Voice URL is `/twiml`). Empty, or no API key, means "Call in this browser" is off. Not a secret. |
| `TWILIO_MESSAGING_SERVICE_SID` | the "Scam Gym drill texts" service | Texts every non-US number from the alphanumeric sender "ScamGym". UK networks reject texts from overseas numbers (Twilio error 21612). Not a secret. |
| `CLAUDE_MODEL` / `CLAUDE_EFFORT` | `claude-sonnet-5-5` / `low` | The coach's model, and the default for the scammer. |
| `SCAMMER_MODEL` | `claude-haiku-5-5` | The scammer's model. |
| `FILLER_AFTER_MS` | `1000` | `0` turns the filler off. |
| `SCAMMER_VOICE` / `COACH_VOICE` | ElevenLabs "Amelia" (young British woman) at speed 0.9 / Twilio's default en-GB voice, both on the low-latency `flash_v2_5` model | ElevenLabs voice in Twilio's `ID-model-speed_stability_similarity` form (speed 0.7 to 1.2) (`v4` voices take `ID-v4-stability_similarity`: more expressive, but slower to start speaking). Lower stability sounds more natural. If Twilio rejects the scammer's voice, the call keeps the coach's. |
| `SCAMMER_VOICE_US` / `COACH_VOICE_US` | ElevenLabs "Rachel" / Twilio's default en-US voice, both on `flash_v2_5` | Voices for +1 numbers. |
| `TTS_PROVIDER`, `TRANSCRIPTION_PROVIDER`, `SPEECH_MODEL` | `ElevenLabs`, `Deepgram`, `nova-3-general` | The language (en-GB or en-US) follows the drilled number: +1 is US, anything else UK. |
| `TURN_DETECTION` | `true` | Conversation Relay's turn detection. |
| `TURN_EOT_THRESHOLD`, `SPEECH_TIMEOUT_MS` | `0.7`, `1200` | Turn detection tuning (`eotThreshold`, `speechTimeout`). Lower values end the caller's turn sooner; Twilio's defaults are 0.8 and 2,000 ms. Leave unset to keep them. |
| `MAX_CALL_SECONDS`, `MAX_SCAM_TURNS` | `600`, `14` | |
| `MAX_CODE_DELAY_MS` | `12000` | Longest the code text waits for Julie to finish saying she's sending it (`0`: sent at once). |
| `REFUSAL_TURNS` | `3` | Caller turns after the code text (or from the start, before it) before Julie may end the drill on a refusal. |
| `ALLOWED_DIAL_PREFIXES`, `CALLS_PER_NUMBER_PER_DAY`, `CALLS_PER_DAY`, `ALLOWED_ORIGINS` | `+1,+44`, `3`, `25`, scamgym.app | Guard rails for `POST /call`, inbound calls and browser drills, which share the counts (UTC days; a browser counts like a number). At about $0.60 a drill, 25 a day caps the worst case near $15 a day. |
| `WRONG_CODES_PER_DAY` | `10` | Wrong access codes one visitor (by IP) may try a day; 200 in total shuts the gate for the day. |
| `PUBLIC_BASE_URL`, `SCORECARD_DAYS` | `https://scamgym.app`, `30` | Scorecard links are `PUBLIC_BASE_URL/s/<id>`; unset means no page, just a texted summary. Records delete themselves after `SCORECARD_DAYS`. |
| `VALIDATE_TWILIO_SIGNATURES` | `true` | Leave on. |
| `MEMORY_DAYS` | `90` | How long a caller's memory is kept after their latest drill (see "Caller memory"). |
| `TWILIO_MEMORY_STORE_ID` | Scam Gym's store | A Twilio Conversation Memory store (`mem_store_...`). Empty means memory is kept only in Scam Gym's own store. |
| `LEARNING` | `on` | Update each drill's playbook after every call (see "Learning from each drill"). Anything else switches it off; reviewed lessons in the skill files are still used. |

## Caller memory

Scam Gym can remember returning callers, so the next drill is one they haven't done, Julie expects their old defence (in character she is still a stranger), and Sam welcomes them back and compares with last time. A caller who says their first name and agrees to Sam keeping it (`remember_name`) is asked for by name in Julie's opening next time. What is kept, and why, is in [`../agent/memory/README.md`](../agent/memory/README.md); how it is shown to Julie and Sam is in [`../agent/memory/caller-notes.md`](../agent/memory/caller-notes.md).

- **Switch it on** with the `CALLER_MEMORY_KEY` secret: any long random string (for example `openssl rand -hex 32`). It keys the hash that names each caller's record in the `CallerMemoryStore` Durable Object, so the number itself is never stored there. Without it, Scam Gym remembers nobody and Sam has neither `forget_me` nor `remember_name`. Changing it forgets everyone.
- **Twilio Conversation Memory** (optional, used alongside our own store). In the new Twilio Console, accept the AI/ML features addendum, then under Data > Conversation Memory create a Memory store in the account that owns the drill number. New stores already have a `Contact` trait group whose `phone` trait is an identifier. Add a `ScamGym` trait group with `drills` (String), `lastCallAt` (Number) and `calls` (Number). A remembered first name travels inside `drills`, so it needs no trait of its own. Put the store's `mem_store_...` id in `TWILIO_MEMORY_STORE_ID`. The server uses `TWILIO_API_KEY_SID` and `TWILIO_API_KEY_SECRET` if they are set, otherwise the account SID and auth token.
- **How it behaves:** at the start of a call, both stores are read while the welcome plays (at most 1.5 seconds), and the newer answer is used. If neither answers, the drill starts fresh. After the call, the drill is written to both. `forget_me` deletes it from both. Logs show `memory.recalled` (with the source), `memory.name_agreed`, `memory.name_denied`, `memory.remembered` and `memory.forgotten`, never the number or the name.

## Learning from each drill

After the scorecard, one more non-streaming request (the scammer's model, structured JSON) reads the redacted transcript and the scorecard's marked moments and rewrites that drill's playbook: at most five notes for Julie and five for Sam, about callers in general. It lives in the `LessonsStore` Durable Object, one per drill, and both characters read it at the start of the next call of that drill (at most 1 second, or the call goes on without it). The rules the model follows are in [`../agent/skills/learn-from-a-drill/SKILL.md`](../agent/skills/learn-from-a-drill/SKILL.md); the code then drops any note with digits, links or email addresses, and any note for Julie about passwords, PINs, card or account details, installs, links or threats, so a bad review can't teach her anything unsafe. Stopped drills, and drills where the caller said little, are skipped. Logs show `lessons.updated` or `lessons.update_failed`.

To keep a lesson for good, run `SCAM_GYM_URL=<server> SCAM_GYM_CODE=<access code> npm run lessons:pull`, read the lines, and paste the ones worth keeping into the drill's "Lessons" section. Those are sent on every call of that drill, whatever the playbook says.

## Not yet verified on a live call

These follow Twilio's documentation but need a real call to confirm: voice switching with the `config` message, text sent during the welcome greeting playing after it, the scammer's ElevenLabs voice ID being accepted, and how quickly `end` cuts off the coach's goodbye.
