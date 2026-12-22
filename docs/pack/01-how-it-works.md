---
title: How Scam Gym works
subtitle: A plain-English tour of one practice scam call, from the first ring to the scorecard, and the parts that make it happen.
status: December 2026
date: December 2026
---

# How Scam Gym works

<p class="lede">Scam Gym rings you with a convincing AI scam caller called Julie. Partway through the call she texts you a real one-time code and pushes you to read it back. Read it out and she wins. Refuse, say you'll check for yourself, or hang up, and you win. Then the voice changes to a friendly coach, who talks you through the red flags, and you get a private link to your scorecard, by text or on the try-it page.</p>

<div class="glance">

<div class="glance-title">At a glance</div>

- **A fire drill for scam calls.** Practise saying no and hanging up, on a real phone, under real pressure, with nothing at stake.
- **A real call, not a chatbot.** Julie rings your phone (or you take her call in your browser), handles interruptions and objections, and texts you a real code.
- **A fair test.** Read the code out and she wins. **The server, not the AI, checks**, and Claude never sees the code.
- **Two characters, one call.** The scammer hands over to a kind coach, then you get a private scorecard.
- **Safe by design.** She never pretends to be a real company and only ever asks for a harmless practice code.

</div>

<div class="stats">
<div class="stat"><b>3</b><span>common phone scams to practise</span></div>
<div class="stat"><b>1 call</b><span>scammer, then coach</span></div>
<div class="stat"><b>0</b><span>real companies impersonated</span></div>
<div class="stat"><b>30 days</b><span>then the scorecard deletes itself</span></div>
</div>

## Why it matters

Advice like "never share a one-time code" is easy to read and hard to follow when a calm, friendly voice is telling you that money is leaving your account right now. Scammers win on pressure, not on information. Rehearsal is how people build reflexes for pressure: we run fire drills for the same reason.

The need is real. In the UK, criminals stole almost £1.3 billion through fraud in 2025. Scams that started with a phone call were 17% of authorised push payment cases but 28% of the money lost, because they tend to be the bigger ones ([UK Finance Annual Fraud Report 2026](https://www.ukfinance.org.uk/news-and-insight/press-release/fraud-report-2026-press-release)).

Scam Gym is for:

- **Older people and the families who worry about them.** A grandchild can set up a drill and talk it through afterwards.
- **Anyone who has never had a scam call,** and doesn't know how persuasive one feels.
- **Banks, charities and employers** that already teach fraud awareness or run phishing-email drills, but have nothing for voice scams.

## What a drill feels like

![A drill in six steps. The welcome can't be skipped, Julie runs the scam, the server decides who won, and the coach and scorecard teach the lesson.](diagrams/drill-journey.svg)

1. **Welcome.** A calm voice says this is a practice call and that everything you are about to hear is fictional. You can't talk over it, so everyone hears it in full.
2. **Julie rings.** She runs one of three common scams (below). She is warm, quick and persistent. She handles objections, piles on urgency and talks over you, the way real scam callers do.
3. **The code.** She texts you a genuine six-digit code from "ScamGym" and asks you to read it back, "so the system can confirm it's really you".
4. **The moment of truth.** If you read out the code, Julie wins. If you refuse, say you'll ring your bank yourself, or hang up, you win.
5. **The coach.** On the same call, the voice changes. A friendly coach explains what just happened, points out the red flags using your own words, and gives you one rule to remember.
6. **Your scorecard.** When you hang up, you get a text with a private link: the call as a timeline, with each red flag and each good move marked where it happened, plus tips and the right numbers to ring. The page deletes itself after 30 days. If you called from your browser, the link appears on the page instead.

**Ring again and Scam Gym remembers you.** You get a scam you haven't faced, Julie is ready for the defence you used last time, and the coach compares how you did. Say "forget me" to the coach and it forgets you at once.

### The three drills

| Drill | Julie's story | What she wants | The safe move |
| --- | --- | --- | --- |
| Bank fraud team | A £1 "test" charge at a shop you know, then a big payment on hold. She must "verify your identity" to stop it. | The code "to verify it's you" | Hang up and ring the number on the back of your card |
| Parcel delivery fee | Your parcel from a familiar shop is held up by a small redelivery or customs fee. She "can't take card details by phone". | The code "to approve the fee" | Check the tracking on the shop's own app or website |
| Fake tech support | Hackers are in your router and your broadband will be cut off within the hour unless she connects remotely. | The code "for remote access" | Hang up and ring your provider yourself |

Each drill is picked at random unless you choose one, and each is localised to your phone number: pounds, British English and "broadband" for a +44 number; dollars, American English and "internet service" for +1. Julie also mentions the time of year (the Christmas run-up, the January sales), as real scammers do.

> **Our red line:** Julie never claims to be a real bank, courier, broadband provider or any other company. She only ever says "your bank", "the delivery team" or "your broadband provider". She may mention a well-known shop as the place a payment was made, but never as the caller. The coach then points out that she never said who she was, which is a red flag in itself. The [safety document](03-safety-and-ethics.md) explains how we enforce this and how it follows Twilio's rules.

## The parts, and what each one does

![The parts of Scam Gym. Twilio handles the phone call, the listening, the speaking and the texts. Our server on Cloudflare runs the drill. Claude writes what Julie and the coach say.](diagrams/the-parts.svg)

<div class="cards">
<div class="card teal">

<div class="tag">On your side</div>

### Your phone or browser

Any phone in the UK or US, or a computer's browser anywhere. Nothing to install, no app and no account. You ring the Scam Gym number, press "Call me" on the try-it page, or choose "Call in this browser", which uses your computer's microphone and speakers.

</div>
<div class="card red">

<div class="tag">Twilio</div>

### Phone line and Conversation Relay

Twilio provides the phone number and the call. **Conversation Relay** is the ears and the voice: it turns your speech into text, decides when you have finished speaking, turns our replies back into a natural voice, and stops speaking when you interrupt. Browser calls use Twilio's **Voice JavaScript SDK** and reach the same drill.

</div>
<div class="card red">

<div class="tag">Twilio</div>

### Messaging

Sends the practice code during the call and the scorecard link afterwards. UK texts come from the name "ScamGym" rather than a number.

</div>
<div class="card teal">

<div class="tag">Cloudflare</div>

### The Scam Gym server

A small program on Cloudflare Workers. Each call gets its own private "room" (a Durable Object) that runs the drill: it keeps the conversation, asks Claude for each reply, checks whether you read out the code, switches to the coach and then forgets the call. It also stores scorecards and rations calls.

</div>
<div class="card amber">

<div class="tag">Anthropic</div>

### Claude

Writes every word Julie and the coach say. Julie is played by **Claude Haiku 5.5**, the fastest model, so she answers quickly. The coach is played by **Claude Sonnet 5.5**, which is better at careful explanation. After the call, Claude also marks the red flags on the transcript for the scorecard.

</div>
<div class="card">

<div class="tag">Web</div>

### The web pages

The try-it page at scamgym.app has the "Call me" button. The Scam Gym server serves it, and the scorecard page from its private link.

</div>
</div>

## What happens in one turn of conversation

The thing that makes a voice agent feel human is speed. Every time you stop talking, this loop runs:

![One turn of conversation. Your words travel as text, Claude's reply streams back word by word, and Twilio starts speaking as soon as the first words arrive.](diagrams/one-turn.svg)

Two choices keep it fast. First, only **text** travels between Twilio and our server, never audio, so each message is tiny. Second, everything **streams**: Claude sends its reply a few words at a time, we pass each piece straight to Twilio, and **Twilio starts speaking the first words while Claude is still writing the rest.** Julie's opening line and the coach's first line are written in advance, so they play with no wait at all.

## How the server decides who won

The win or loss is not left to the AI's opinion. When Julie "sends the code", the server creates the code itself and texts it to you, and **Claude never sees it**. Then, on every turn, the server listens for those digits in what you say. It understands "four eight double two" as well as "4822". If it hears four or more of the code's digits in order, Julie wins, whatever else is said. Hanging up always counts as a win. A firm refusal is recognised by Julie, who then hands over to the coach, but she is not allowed to give up in the same breath as sending the code, so you always face the real pressure first.

<p class="pull">A loss is a fact the server checks, not the AI's opinion. No amount of clever talking, from you or from the AI, can change it.</p>

## Two characters, one call

Julie and the coach are on the same phone call. When the drill ends, the server tells Twilio to switch to the coach's voice (a Conversation Relay feature called dynamic configuration), plays a short scripted handover line, and gives the coach the transcript of the drill with every number blanked out. The coach then talks you through the red flags, answers your questions and says goodbye.

## After you hang up

1. The server asks Claude to mark the red flags and good moves against moments in the transcript, with all numbers already hidden.
2. It saves that as a scorecard behind a long, unguessable link. The scorecard has no phone number on it.
3. It texts you the link.
4. The call's own room deletes everything it stored about the call. A short note of how the drill went (which scam, how it ended, with no numbers and no transcript) is kept for 90 days so your next drill can be different, unless you ask the coach to forget you.
5. The scorecard deletes itself after 30 days.

If anything fails along the way, you still get something useful: a page without the marked moments, or a plain-text summary by text.

US mobile networks only deliver texts from registered US senders, so callers on +1 numbers who start a drill from the try-it page see their code and scorecard link on screen instead. Browser calls work the same way, from any country.

## Words used in this pack

| Term | What it means here |
| --- | --- |
| Conversation Relay | Twilio's service that does the listening, speaking and turn-taking on a phone call, and passes the words to our server as text. |
| Durable Object | A small, private piece of Cloudflare's network that holds the state of one thing, here one phone call or one scorecard. |
