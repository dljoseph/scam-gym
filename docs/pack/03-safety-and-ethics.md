---
title: Safety and ethics
subtitle: An AI that sounds like a scammer must never become one. These are the rules Scam Gym is built around, and how the code enforces them.
status: December 2026
---

# Safety and ethics

<p class="lede">Scam Gym deliberately imitates a criminal. That only makes sense if it can't be used to harm anyone: not the person being drilled, not a real company, and not a stranger whose number someone types in. We designed the safety in from the first line of code, and wherever we could we made it a rule the server enforces rather than a request to the AI.</p>

<div class="redline">

## Our red line: Julie never pretends to be a real organisation

Real scam callers borrow the name of a real bank, courier or broadband company. Scam Gym copies everything about them **except that**.

- **She never says who she is.** Julie only ever calls from "the fraud prevention team at your bank", "the delivery team" or "the technical support team at your broadband provider". If you ask which one, she deflects, as real scammers often do. She never names or imitates a real bank, courier, internet provider, tech company, person or phone number.
- **Shops appear only as the scene, never as the caller.** She may say a payment was made at a well-known shop, or that your parcel is from one, because that is what makes real scam stories believable. She never claims to be from, work for or speak for any shop.
- **The vagueness becomes the lesson.** Afterwards the coach points out that she never said which bank, courier or provider she was from, and that this is itself a red flag.

**Why we hold this line.** Using a real company's name would be deceptive and unfair to that company. It would also break the rules we build on. Twilio's Acceptable Use Policy prohibits *"Creating a false identity or any attempt to mislead others as to the identity of the sender or the origin of any data or communications"*, and the hackathon rules require entrants to use third-party services in line with their terms. Our texts meet Twilio's Messaging Policy requirement that every message *"must clearly identify you ... as the sender"*: UK texts arrive from the sender name "ScamGym", and every text begins "Scam Gym practice drill".

**How it is enforced.** Julie's opening line in each drill is written by us, not by the AI, so the first words a caller hears never name a company. The rule is repeated in her instructions for every drill, and automated tests check it for the bank and parcel drills. Twilio's policies: [Acceptable Use Policy](https://www.twilio.com/en-us/legal/aup), [Messaging Policy](https://twilio.com/legal/messaging-policy).

</div>

## Our six rules

<div class="cards three">
<div class="card teal">

### 1. Practice, by consent

A drill only happens when you ring us or ask us to ring you. Every call opens with a message that says it is practice and fictional.

</div>
<div class="card red">

### 2. No real organisations

Julie never names or imitates a real bank, courier, internet provider or tech company, or a real person or phone number.

</div>
<div class="card amber">

### 3. Nothing worth stealing

The only thing Julie ever asks for is the drill's own harmless code. Never card numbers, PINs, passwords or links.

</div>
<div class="card teal">

### 4. Keep almost nothing

No accounts, no phone numbers on scorecards, numbers hidden in transcripts, a few words about how your drills went (forgotten on request), and everything deleted on a timer.

</div>
<div class="card red">

### 5. Can't be abused

Calls per number and per day are capped, every call has a time limit, and only Twilio can open a call to our server.

</div>
<div class="card amber">

### 6. Kind, not shaming

Losing a drill is the point of practice. The coach is warm, explains why the trick works, and tells you where to get real help.

</div>
</div>

## 1. Practice, by consent

- **Opt-in only.** Drill calls go to people who ring the Scam Gym number themselves, or who type their own number into the try-it page and press "Call me".
- **A welcome you can't skip.** Every call begins: *"Welcome to Scam Gym. This is a practice call, and everything you're about to hear is fictional. In a moment, a pretend scam caller will come on the line. Treat it like a real call. You can hang up at any time."* Twilio is told not to let anyone talk over it, so it is always heard in full.
- **Labelled texts.** The code text says *"Scam Gym practice drill"* and warns you never to share the code. In the UK it comes from the sender name "ScamGym".
- **Hang up any time.** Hanging up always counts as a win, so leaving is never a penalty.

> **Watch out:** someone could type in another person's number. That person would still hear the practice welcome first, and the number can only be called a few times a day. Before any public launch we will add a one-tap text confirmation, so a number has to agree before its first drill.

## 2. No real organisations

- See "Our red line" above: Julie never claims to be a real bank, courier, provider or company, and shops appear only as the place a payment was made or a parcel was ordered from.
- The scam stories copy patterns that UK Finance, Action Fraud, Ofcom and the US Federal Trade Commission already publish in public warnings. We teach nothing a criminal couldn't read in a fraud-awareness leaflet.
- These rules are written into Julie's instructions for every drill.

## 3. Nothing worth stealing

- The code Julie asks for is created by our server, means nothing and approves nothing. **Claude never sees it.**
- Julie never asks for card numbers, PINs, passwords, account numbers, dates of birth or addresses. If a caller starts to give real details, she stops them politely and says she only needs the code. In the parcel drill she even says she "can't take card details over the phone".
- She never asks you to click a link, visit a website, or download or install anything, including in the tech support drill, where real scammers would.
- If a caller reads out real digits anyway, they are blanked out of the transcript, the logs and the scorecard (see below).

## 4. Keep almost nothing

| What | Where it lives | How long |
| --- | --- | --- |
| The live conversation | The call's own private "room" on Cloudflare | **Deleted when the call ends** |
| The scorecard | A separate private store on Cloudflare, behind a long random link | **Deletes itself after 30 days** |
| How your drills went | Which drill, how it ended, and a few words on what you did well or missed, with digits removed. Your first name only if you said it and then said yes when the coach asked to keep it. No recording, no transcript. Kept in Twilio Conversation Memory (found by your number) and in our own store on Cloudflare (named by a keyed, scrambled version of your number) | **90 days after your latest drill**, or straight away if you say "forget me" to the coach |
| Your phone number | Not on the scorecard. The call limiter keeps only a one-way scrambled (hashed) version, to count calls. Twilio holds it with your drill memory, as it does for every call it connects | Reset every day; memory as above |
| Numbers you say | Blanked out of the transcript, logs and scorecard, whether spoken ("four eight two two") or written | **Never stored** |
| Logs | Cloudflare's logs, with digits blanked | Cloudflare's standard log retention |

The scorecard link contains 128 random bits, so it can't be guessed. The page needs no login, tells search engines not to index it, tells browsers not to cache it, and returns "not found" once it expires. It shows the date and the redacted conversation, nothing that identifies you.

Scam Gym remembers how your drills went so the next one can be harder and different: Julie expects your old defence (without letting on), and the coach welcomes you back and compares with last time. If you agreed to your first name being kept, Julie asks for you by it, as real scammers often can, and the coach explains why that proves nothing. The name never appears on the scorecard page. The coach tells every caller all this and how to make it forget them.

There are no accounts, no tracking and no marketing. The transcript is sent to Claude to write replies and the scorecard, under Anthropic's commercial API terms.

## 5. Can't be abused

- **Only Twilio can start a call conversation.** Twilio signs every request it sends us, and the server checks the signature. The live connection uses a one-off, call-specific token that expires after 30 minutes, so nobody else can open a connection and spend our AI budget.
- **Limits on "Call me":** UK and US numbers only, at most 3 drills per number per day, and an overall cap of 50 drills a day, enforced by a single counter on the server.
- **Limits inside a call:** at most 14 turns in the scam phase and 10 minutes per call, after which the server ends the call. Outbound calls also carry a Twilio time limit.
- **Spending caps:** the Anthropic account for Scam Gym has a monthly spending cap, and Cloudflare runs on the free plan, which can't bill us.
- **No secrets in the code.** API keys live in Cloudflare's encrypted settings, never in the repository.
- **An access code during judging:** the try-it page's "Call me" button needs a code, so it can't be used to drain the daily cap.

## 6. Kind, not shaming

- The coach never mocks or blames. If you read out the code, the coach explains why it was hard to resist, which pressure tactic got you, and the one rule that would have saved you.
- Every debrief ends with real, local help: in the UK, call **159** to reach your own bank safely and forward scam texts to **7726**; in the US, forward scam texts to **7726** and report fraud to the Federal Trade Commission at **reportfraud.ftc.gov**.
- The drill is short (a few minutes), and you can stop at any moment.

## What the AI is and isn't trusted with

| Decision | Who makes it |
| --- | --- |
| What Julie and the coach say | Claude, within written rules |
| Whether you read out the code (a loss) | **The server**, by matching digits |
| Whether the call has gone on too long | **The server**, by turn and time limits |
| What the code is, and sending it | **The server** |
| Who gets called, and how often | **The server**, from your own request and the limits |
| Which red flags to show on the scorecard | Claude, from a transcript with numbers hidden |

## Questions we expect, answered

**Could a criminal use Scam Gym to rehearse their own script?** Not usefully. Julie only follows three well-known scripts that fraud charities already publish, she can't be pointed at a real person or company, and the only thing she collects is a meaningless code.

**Could it scare someone vulnerable?** It could be uncomfortable, which is why every call opens with a clear practice warning, can be ended at any time, and finishes with a kind coach. For older relatives we suggest a family member sets up the drill and talks it through afterwards.

**Does it pretend to be human?** Julie plays a role on a call that has just told you it is a practice drill with a pretend caller. The coach is open about being part of Scam Gym.
