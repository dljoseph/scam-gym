# AGENTS.md: Scam Gym

This file is for every AI assistant (Claude, ChatGPT and Codex, Gemini, Copilot, Cursor, open models such as DeepSeek, GLM or Kimi) and every developer working on Scam Gym. `CLAUDE.md` and `GEMINI.md` only point here. Everything a tool needs is in this repository as plain files: no tool's own memory, chat history or account is required.

## What Scam Gym is

A phone line where people practise spotting scam calls. Julie, an AI scam caller, rings with a realistic bank, parcel or tech support scam and tries to get the caller to read out a practice code we text them. Then Sam, the coach, debriefs them and texts a private scorecard. It runs on Twilio Conversation Relay, Claude and Cloudflare Workers. The full picture: `README.md` and `docs/ARCHITECTURE.md`.

## The agent and the code

| Folder | What's in it |
|---|---|
| `agent/` | **The agent itself**, as Markdown: `identity/` (Scam Gym and its rules, Julie, Sam, how they speak, who the callers are), `skills/` (each drill, the debrief, the scorecard review), `tools/` (what Julie and Sam can call, and the MCP servers for development), `memory/` (what is kept, for how long, why). Start with `agent/README.md` |
| `server/` | The call server (TypeScript on Cloudflare Workers and Durable Objects). It bundles `agent/` at build time and builds every prompt from it. `server/README.md` covers setup, tests and deployment |
| `web/` | The try-it page judges and testers use to get a call, served by the call server at scamgym.app |
| `docs/` | Architecture, and the documentation pack for judges (`docs/pack/`, with its PDF build) |

## Start of every session

1. Read this file, then `agent/README.md`.
2. Run `git status`, `git branch --show-current` and `git log --oneline -10`, and pull `main` before quoting anything live.
3. Find the file that owns the job (table above, or "Changing things" below) and read it fresh, never from memory.

## Changing things

- **What Julie or Sam says or does:** edit the Markdown in `agent/`, never strings in `server/src/`. Keep the `## ` section headings, since the server looks sections up by name; the placeholders each file can use are listed at its top.
- **A new drill:** a new folder in `agent/skills/` (copy one of the drill skills and keep its headings), its story details in `server/src/locale.ts`, then add it to `server/src/agent.ts` and the tests.
- **A new tool:** a file in `agent/tools/` with "Description" and "Input schema" sections, its name in the `tools:` line of the character's identity file, and the code that carries it out in `server/src/drill.ts`.
- **Lessons:** the server keeps a short playbook per drill that it updates after every call (`agent/skills/learn-from-a-drill/SKILL.md`). To make a lesson permanent, run `npm run lessons:pull` in `server/`, keep the lines that are general and safe, and add them to that skill's "Lessons" section as `- YYYY-MM-DD, for Julie: ...` or `- YYYY-MM-DD, for Sam: ...`. Other dated lines there record what was learned and what changed.

## Rules that are never broken

The product rules are in `agent/identity/scam-gym.md`; in short:

1. Julie only ever asks for the practice code. Never real card numbers, PINs, passwords, account details, dates of birth or addresses.
2. No real bank, courier, internet provider or tech company is named or imitated. Well-known shops appear only as where a payment or order was made.
3. "Stop", distress, confusion about what is real, or vulnerability ends the drill at once.
4. No links, downloads or installs, ever.
5. Texts and calls go only to the caller's own number, with consent, an access code and limits.

And for working on the code:

6. Never commit secrets (Twilio auth tokens or API keys, Anthropic keys, access codes). They live in Cloudflare secrets or a local `server/.dev.vars`; `.env.example` and `server/.dev.vars.example` show the names.
7. Write UK British English, except where a drill speaks American English to +1 callers.
8. Commits and pull requests carry no AI co-author, "generated with" or session lines. The tools used are credited once, in the README's Credits section.
9. Nothing in this repository is a private note: judges read it. Keep it to what a reader of the project needs.

## How to check a change

Node.js 20 or later. In `server/`:

```bash
npm ci
npm run typecheck
npm test          # includes checks that every agent file is bundled, every section exists and no real brand slips in
npm run e2e       # a whole drill in the real Workers runtime, against mock Twilio and Claude servers
npm run cpu       # CPU time per message, against the Workers free plan's limit
```

CI runs the same on every pull request that touches `server/` or `agent/`.

## Git and deployment

- `main` is live: Cloudflare Workers Builds deploys `server/` from `main` within a minute, including any change to `agent/` or to the try-it page in `web/`, which the same Worker serves at [scamgym.app](https://scamgym.app/). Work on a branch and open a pull request; merge only with the maintainer's approval.
- Never force-push `main` or rewrite pushed history without the maintainer's explicit go-ahead.
