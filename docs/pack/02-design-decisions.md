---
title: Why we built it this way
subtitle: The main decisions behind Scam Gym, the reasons for each, and what we gave up, checked against the five judging criteria.
status: December 2026
layout: decisions
---

# Why we built it this way

<p class="lede">Every choice below was made for one of three reasons: to make the call feel like a real person is on the line, to keep it safe, or to keep it nearly free to run. Where a choice cost us something, we say so.</p>

<div class="glance">

<div class="glance-title">The four decisions that matter most</div>

- **Conversation Relay does the listening, speaking and turn-taking** (decision 3), so the call feels natural and our server only handles text.
- **No dead air** (decision 4): replies stream word by word, opening lines are scripted, and a natural filler covers any slow reply.
- **The server, not the AI, decides who won** (decision 6). Claude never sees the code.
- **Julie never pretends to be a real organisation** (decision 8), so the drill is realistic without deceiving anyone about who is calling.

</div>

Each decision is tagged with the judging criteria it serves most.

## The idea

### 1. A scam caller as the character

<p class="crit">Innovation · Potential impact</p>

**We chose:** a voice-first character (Track 2) whose job is to be convincing, so that you can practise beating her.

**Why:** most voice agents try to help you. Julie tries to trick you, and the "win" is hanging up on her. That turns a serious problem into a short, memorable game that people want to try again, and it tests the hardest thing a voice character can do: sound natural while under pushback. It also fits the phone perfectly, because the phone is where these scams happen.

**What we gave up:** a scam caller needs careful guardrails (see the safety document), and some people will find the call uncomfortable. The welcome message and the kind coach are there for that.

### 2. A real code, read out loud, as the test

<p class="crit">Design · Innovation</p>

**We chose:** to end every drill the same way. Julie texts you a real one-time code and asks for it back.

**Why:** asking for a one-time code is the most common move in real phone scams, because the code approves a payment or a new device. It is a clear, fair test: you either read it out or you don't. It also lets the server, not the AI, decide the result (decision 6).

**What we gave up:** some real scams end differently (a "safe account" transfer, a gift card). We kept one consistent ending so the drills are comparable and the lesson is simple.

## The conversation

### 3. Twilio Conversation Relay, not raw audio streams

<p class="crit">Technological implementation · Design</p>

**We chose:** Conversation Relay, which handles speech recognition, the voice, turn-taking and interruptions, and sends our server plain text.

**Why:** natural turn-taking is the hardest part of a voice agent and the part people notice most. Conversation Relay gives us proven turn detection, interruption handling and the option to ignore "mm-hm" backchannels, so we could spend our time on the character instead of on audio plumbing. Text messages are tiny, which keeps the server fast and cheap. It also lets us switch voices mid-call (decision 5).

**What we gave up:** we never hear the caller's tone of voice, so the coach can't comment on how nervous someone sounded, only on what they said.

### 4. Streaming everything, and never leaving dead air

<p class="crit">Design · Technological implementation</p>

**We chose:** to stream Claude's reply to Twilio a few words at a time; to script Julie's opening line and the coach's first line; and to have Julie say "Okay." or "Right." if her reply hasn't started within a second.

**Why:** silence is what makes a voice bot feel like a bot. Streaming means Julie starts speaking while Claude is still writing. The scripted lines play instantly. The filler covers the rare slow reply the way a real call-centre agent would. We also tuned turn detection to end your turn a little sooner than Twilio's defaults.

**What we gave up:** a little control. Julie can't plan a long reply before she starts speaking, so her prompt asks for short, spoken sentences.


### 5. One call, two characters

<p class="crit">Design · Innovation</p>

**We chose:** to keep the scammer and the coach on the same call, switching voice with Conversation Relay's dynamic configuration.

**Why:** the lesson lands best in the moment, while your heart is still racing. A clear change of voice tells you the drill is over without a jarring hang-up and call-back.

**What we gave up:** a slightly more complex call engine, with two phases and a scripted handover line to cover the switch.

## The brains

### 6. The server decides who won, not the AI

<p class="crit">Technological implementation · Innovation</p>

**We chose:** to have the server create the code, text it, and listen for its digits in what you say. Claude never sees the code.

**Why:** an AI judging its own game could be argued with, flattered or confused. A fixed check can't. It understands digits said in any way ("four eight double two"), and it means a loss is always a fact. We also stop Julie giving up in the same breath as sending the code, so every caller faces the real pressure.

**What we gave up:** nothing much. A firm refusal still needs Julie's judgement to end the drill, which is the right call: real scammers give up when you hold firm.

### 7. Two Claude models: a fast one for Julie, a careful one for the coach

<p class="crit">Technological implementation · Design</p>

**We chose:** Claude Haiku 5.5 for Julie and Claude Sonnet 5.5 for the coach, with thinking turned off and the effort setting low for speed, and with prompt caching on.

**Why:** Julie's replies must start fast and stay short and in character, which is exactly what Haiku 5.5 is built for. The coach has a harder job: reading the whole transcript, picking out the moments that matter, and explaining kindly. Sonnet 5.5 does that better, and a slightly longer pause is natural for a coach. Caching the instructions and the growing conversation keeps both fast and cheap.

**What we gave up:** two models to tune instead of one.

### 8. Fictional organisations, real shops

<p class="crit">Potential impact</p>

**We chose:** Julie never names a bank, courier, internet provider or tech company. She says "your bank" or "the delivery team". Well-known shops appear only as the place a payment was made or a parcel was ordered from.

**Why:** impersonating a real organisation would be wrong, and could break trademark and impersonation rules. Real scammers often avoid naming the bank too, so it is realistic. Naming a familiar shop as the place of a purchase is what makes real scam stories believable, and teaching that trick is part of the lesson.

**What we gave up:** a little realism in the opening line. In practice callers rarely notice.

## The plumbing

### 9. Cloudflare Workers and Durable Objects for the server

<p class="crit">Technological implementation</p>

**We chose:** to run the call server on Cloudflare's free plan, with one Durable Object (a small private "room") per call.

**Why:** Conversation Relay needs a public, always-on, secure WebSocket address. Ordinary shared web hosting can't accept those. Cloudflare can, for free. A Durable Object per call is a natural fit: it holds one conversation's state, can sleep between messages (the "hibernation" feature) so it costs nothing while waiting, and disappears when the call ends.

**What we gave up:** the free plan allows only 10 milliseconds of computing per message. We measured every type of message, kept the code lean, and "warm up" the AI library while the welcome message plays so the first reply doesn't run over. Workers Paid ($5 a month) is the fallback if live calls ever hit the limit.

### 10. A simple static try-it page

<p class="crit">Design · Presentation</p>

**We chose:** a single HTML page at scamgym.app, served by the same Cloudflare Worker that runs the calls, with a "Call me" button that asks the server to ring you.

**Why:** judges and visitors need a one-tap way in, with no account. Keeping the page static means it can't break under load, and serving static files from a Worker is free. One address for the page, the calls and the scorecards also means there is only one thing to keep running.

**What we gave up:** no accounts or history. That is deliberate (see the safety document).


### 11. Texts from "ScamGym" in the UK; on-screen codes in the US

<p class="crit">Technological implementation · Design</p>

**We chose:** to send UK texts from the alphanumeric sender name "ScamGym", and to show US callers their code and scorecard link on the try-it page instead of texting them.

**Why:** UK mobile networks reject texts from overseas numbers, and a named sender is clearer and more honest anyway. Texting US phones needs a US business registration, and verification for toll-free numbers can take weeks. Showing the code on screen keeps the drill working for US judges at no cost.

**What we gave up:** US callers don't get the real "a text just arrived" moment.

### 12. A private web page for the scorecard, not an app

<p class="crit">Design · Potential impact</p>

**We chose:** to text a link to a scorecard page rather than build an app or ask people to log in.

**Why:** older people especially won't install an app for a one-off drill. A link works on any phone. The link is long and random so it can't be guessed, the page is hidden from search engines, and it deletes itself after 30 days.

**What we gave up:** no long-term progress tracking. We think privacy matters more for a first version.

## How we built it

### 13. Built with tests, not just demos

<p class="crit">Technological implementation</p>

**We chose:** to test the call engine without making real calls: around 50 automated tests, a full end-to-end drill run through the real Cloudflare runtime against pretend versions of Twilio and Claude, and a script that measures the computing time of every message. They run on every change in GitHub Actions.

**Why:** a phone demo that works once isn't enough when judges call at random times for weeks. Tests let us change Julie's behaviour safely, and they cost nothing to run.

## What we would do next

- **Faster replies:** try newer speech recognition and measure end-to-end delay on real calls.
- **More scams:** romance and investment scams, and "Hi Mum" texts (we dropped that one for now because doing it properly would mean cloning a family member's voice, which we won't do).
- **Verify the number before the first drill:** a one-tap text confirmation, so nobody can send a drill to someone else's phone.
- **More languages and voices.**
- **For organisations:** a version a bank, charity or employer could run for its own customers or staff, with its own approved wording and reporting on how many people held firm.
