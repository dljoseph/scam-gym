# Scam Gym

**Spar with a convincing AI scam caller on a real phone call, then get coached.**

Scam Gym is a voice-first NPC for the [Twilio Voice AI Hackathon](https://twilio.devpost.com) (Track 2: Voice-First NPC). It lets people rehearse the moment a scam caller rings, whether it's "your bank's fraud team", a courier chasing a delivery fee or "tech support", so they recognise the pressure tactics and hang up when it happens for real.

## Try it

- **Ring it:** call **+1 779 204 7816** from any phone. You get one of the three drills at random. (From outside the US, your normal international call rate applies.)
- **Or get a call:** open [scamgym.app](https://scamgym.app/), pick a scam, enter your number and Scam Gym rings you within seconds. The page follows the call live, round by round, and shows the practice code too, in case texts can't reach your phone. Judges: the access code is in the testing instructions on Devpost.
- **Or take the call in your browser:** on the same page, choose **Call in this browser**. Your computer becomes the phone, using its microphone and speakers, so it works from any country with no phone number. The practice code and your scorecard link appear on the page.

Every drill is a real call, and you can hang up at any time.

## How a drill works

1. You ring the Scam Gym number, tap **Call me** on the web page, or take the call in your browser. A short intro says a drill is starting.
2. Julie, the scam caller, rings with one of three common scams (a surprise, unless you pick one):
   - **Bank fraud team:** a £1 "test" charge, then a bigger payment on hold at a shop you'll recognise, such as Amazon. She needs a code to "verify your identity".
   - **Parcel delivery fee:** your parcel from a familiar shop is held up by a £1.45 redelivery fee or customs charge. She "can't take card details over the phone", so she needs the code your "bank" texts to approve it.
   - **Fake tech support:** hackers have got into your router, and your broadband will be cut off within the hour unless she connects remotely with an access code.

   She never names a real bank, courier or provider, just as real scammers often avoid it. Each drill is localised to your number: pounds, British English and "broadband" for +44, dollars, American English and "internet service" for +1. She creates urgency, handles your objections and talks over you, the way real scammers do.
3. Mid-call, she texts you a harmless one-time code and pushes you to read it back.
4. Read it out and you lose. Say you'll check for yourself (ring your bank on the number on your card, check the tracking on the shop's own app, call your provider), refuse, or hang up, and you win.
5. The voice changes to a friendly coach, who debriefs you on the red flags. When you hang up you get a text with a private link to your scorecard: the call as a timeline, with each red flag marked where it happened, and tips.
6. Ring again and Scam Gym remembers you: you get a drill you haven't faced, Julie is ready for the defence you used last time, and the coach recalls your last drill and compares how you did. Tell them your first name and say yes when the coach asks to keep it, and next time Julie opens with "Hello, is that Priya?", just as a real scammer with your details would.

## Who it is for

Older people and the families who worry about them, bank customer-education teams, and employers who run phishing drills but have nothing for voice scams.

## How it uses Twilio

- **Programmable Voice + Conversation Relay** for real-time speech-to-text, text-to-speech and turn-taking, streamed over a WebSocket to our call server on Cloudflare Workers (one Durable Object per call). We rely on Smart Turn Detection, interruption handling and `ignoreBackchannel`.
- **Conversation Relay Dynamic Configuration** to switch voice and persona mid-call, from scammer to coach.
- **Programmable Messaging (SMS)**, triggered by a Claude tool call, for the one-time code during the call and the scorecard afterwards. UK numbers get their texts from the alphanumeric sender "ScamGym" through a Messaging Service, because UK networks reject texts from overseas numbers.
- **Voice API outbound calls** for the hosted "Call me" trigger.
- **Voice JavaScript SDK** for drills in the browser: the server signs a short-lived access token that can start one call to a TwiML App, which reaches the same Conversation Relay webhook as a phone call.

The LLM is [Claude](https://www.anthropic.com/claude) via the Anthropic API: a fast model plays Julie, so she answers quickly, and a stronger one runs the coach's debrief and marks up the scorecard. How the pieces fit, with a diagram, is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Julie lives in plain files

Julie, Sam and the drills aren't hard-coded. The [`agent/`](agent/README.md) folder holds them as Markdown that anyone, or any AI model, can read and change: who [Julie](agent/identity/julie.md) and [Sam](agent/identity/sam.md) are, Scam Gym's [rules](agent/identity/scam-gym.md), one skill per drill (for example the [bank fraud call](agent/skills/bank-fraud-call/SKILL.md)), the [tools](agent/tools/README.md) they can call and [what is remembered](agent/memory/README.md). The skills improve as people use them: after each drill, Scam Gym [updates that drill's playbook](agent/skills/learn-from-a-drill/SKILL.md) with a few anonymous notes on how callers react, which Julie and Sam read on the next call, and the best notes are written into the skill files for good. The call server bundles the folder when it is deployed and builds every prompt from it, and tests check that nothing is missing and no real brand slips in. [`AGENTS.md`](AGENTS.md) tells any coding assistant how to work on the project.

## Safety guardrails

- No real bank, courier, internet provider or tech company is ever named or imitated. Well-known shops appear only as the place a payment was made or a parcel was ordered from.
- Julie never asks you to click a link, visit a website, or download or install anything: the only thing she asks for is the drill's own code.
- It never asks for or stores real card numbers, PINs or passwords. Spoken digits are redacted from logs and from the scorecard.
- The scorecard page has an unguessable link, no login, no phone number on it, and deletes itself after 30 days.
- Scam Gym remembers only how your drills went (which drill, how it ended, a few words on what you did well or missed), never what you said, for 90 days, and your first name only if you say yes when the coach asks. The coach tells you, and saying "forget me" deletes it all at once. Details: [agent/memory](agent/memory/README.md).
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

## Documentation

The [documentation pack](docs/pack/README.md) explains Scam Gym in plain English, with branded PDFs: how it works, why we built it this way, safety and ethics, a judges' testing guide and running costs. The technical design is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Credits

Built by Darren ([@dljoseph](https://github.com/dljoseph)). Tools used to build the project: [Claude Code](https://claude.com/claude-code) for coding and documentation, and ChatGPT for the cover image. The call server began as a port of Twilio's Anthropic Conversation Relay starter ([pkamp3/cr-anthropic-demo](https://github.com/pkamp3/cr-anthropic-demo), MIT licence).

## Licence

[MIT](LICENSE)
