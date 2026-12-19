# Scam Gym

**Spar with a convincing AI scam caller on a real phone call, then get coached.**

Scam Gym is a voice-first NPC for the [Twilio Voice AI Hackathon](https://twilio.devpost.com) (Track 2: Voice-First NPC). It lets people rehearse the moment a "bank fraud team" rings, so they recognise the pressure tactics and hang up when it happens for real.

> Status: early development. The sections below describe what we are building.

## How a drill works

1. You ring the Scam Gym number, or tap **Call me** on the web page. A short intro says a drill is starting.
2. A caller from **"your bank's fraud team"** warns you about a suspicious payment: a £1 "test" charge, then a bigger one on hold at a shop you'll recognise, such as Amazon. No bank is ever named, just as real scammers often avoid it, and the drill is localised to your number: pounds and British English for +44, dollars and American English for +1. It creates urgency, handles your objections and talks over you, the way real scammers do.
3. Mid-call, it texts you a harmless one-time code and pushes you to read it back "to verify your identity".
4. Read it out and you lose. Say you'll ring your bank on the number on your card, or hang up, and you win.
5. The voice changes to a friendly coach, who debriefs you on the red flags. When you hang up you get a text with a private link to your scorecard: the call as a timeline, with each red flag marked where it happened, and tips.

## Who it is for

Older people and the families who worry about them, bank customer-education teams, and employers who run phishing drills but have nothing for voice scams.

## How it uses Twilio

- **Programmable Voice + Conversation Relay** for real-time speech-to-text, text-to-speech and turn-taking, streamed over a WebSocket to our call server on Cloudflare Workers (one Durable Object per call). We rely on Smart Turn Detection, interruption handling and `ignoreBackchannel`.
- **Conversation Relay Dynamic Configuration** to switch voice and persona mid-call, from scammer to coach.
- **Programmable Messaging (SMS)**, triggered by a Claude tool call, for the one-time code during the call and the scorecard afterwards. UK numbers get their texts from the alphanumeric sender "ScamGym" through a Messaging Service, because UK networks reject texts from overseas numbers.
- **Voice API outbound calls** for the hosted "Call me" trigger.

The LLM is [Claude](https://www.anthropic.com/claude) via the Anthropic API.

## Safety guardrails

- Fictional brands only, never a real bank.
- It never asks for or stores real card numbers, PINs or passwords. Spoken digits are redacted from logs and from the scorecard.
- The scorecard page has an unguessable link, no login, no phone number on it, and deletes itself after 30 days.
- Scam scripts follow patterns already published in public fraud-awareness guidance.
- Drill calls only go to people who have asked for one.

## Getting started

Requirements: Node.js 20 or later, a Cloudflare account (the free plan is enough), a Twilio account upgraded from trial (Conversation Relay is not available on trial accounts), a Twilio phone number, and an Anthropic API key.

```bash
git clone https://github.com/dljoseph/scam-gym.git
cd scam-gym/server
npm install
cp .dev.vars.example .dev.vars   # then fill in your keys
npm test && npm run e2e          # mocks only: no calls, texts or tokens
npm run dev                      # local server on http://localhost:8787
```

The call server, its tests and deployment steps are described in [server/README.md](server/README.md).

## Licence

[MIT](LICENSE)
