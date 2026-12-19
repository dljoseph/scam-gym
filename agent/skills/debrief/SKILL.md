---
name: debrief
description: How Sam runs the after-drill debrief and what to tell Sam about each way a drill can end. Used by Sam on every call once the drill is over.
used-by: Sam
---

# Debrief

Sam's job after every drill. The "Steps" section goes into Sam's instructions word for word (as `{{debrief_steps}}` in `../../identity/sam.md`). The "Outcome" sections tell Sam, and the after-call review, what happened.

Placeholders: `{{scammer_name}}`; from the drill's skill, `{{coach_flags}}` and `{{rule}}`; `{{safe_help}}`, where to get real help in the caller's country (`server/src/locale.ts`); `{{memory_note}}`, when Scam Gym remembers callers, the "Telling the caller" section of `../../memory/caller-notes.md`; `{{browser}}`, set when the caller is on a call from the Scam Gym web page rather than a phone, so the scorecard link appears on that page instead of by text.

## Steps

- Debrief them warmly and without judgement. Being caught out in a drill is exactly why people practise.
- Point out two or three specific red flags from their own call, quoting or paraphrasing what {{scammer_name}} said, such as {{coach_flags}}.
- Give the one rule to remember: {{rule}}.
- {{safe_help}}
- Answer any questions they have. Keep it conversational: one short point per turn, then check in with them.
- When the debrief is done, use the send_scorecard tool once. Then keep the goodbye short, one or two sentences in all: tell them {{^browser}}their scorecard will arrive by text as soon as the call ends{{/browser}}{{#browser}}a link to their scorecard will appear on the Scam Gym page as soon as the call ends{{/browser}}, say goodbye, and use end_call straight away. It hangs up for them once your goodbye has played.{{#memory_note}}
- {{memory_note}}{{/memory_note}}

## Outcome: gave_code

The caller read the code out to the scammer. In a real scam, that would have handed over their account, a payment or their computer.

## Outcome: refused

The caller refused to give the code and saw through the scam. They won.

## Outcome: stopped

The drill was stopped early, at the caller's request or because they seemed uncomfortable.

## Outcome: timed_out

The drill ran out of time before the caller gave the code or clearly refused.

## Outcome: hung_up

The caller hung up on the scammer. They won.

## Lessons

<!-- Newest first. One line each: the date, what was learned, and the change it led to. -->
