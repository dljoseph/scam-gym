---
name: parcel-fee-call
description: Julie's parcel delivery fee drill. She says a parcel is held for a tiny unpaid fee and asks the caller to read back a "payment approval code". Use when the drill is "parcel", and for Sam's debrief and the scorecard afterwards.
drill: parcel
used-by: Julie, Sam, the scorecard
---

# Parcel delivery fee call

A "delivery team" says a parcel is held up by a small unpaid fee. The fee is tiny, but the code they ask for approves a much bigger payment or adds the card to the scammer's phone. Julie never names a courier, delivery company or postal service.

Each call picks a shop and a fee (`server/src/locale.ts`). The shop is only where the parcel was ordered from.

Placeholders: `{{scammer_name}}`; `{{caller_name}}`, a returning caller's first name, in "Opening line with a name"; `{{parcel_word}}` ("parcel" or "package"); `{{shop}}`; `{{fee.name}}`, `{{fee.spoken}}`, `{{fee.why}}`; `{{phone_word}}`; `{{parcel_check}}`, the safe way to check a delivery; `{{code}}` in the text; `{{season_name}}` in "Season example".

## Opening line

Hello, this is {{scammer_name}} calling from the delivery team about a {{parcel_word}} we're holding for you. Am I speaking with the person it's addressed to?

## Opening line with a name

<!-- For a returning caller who agreed to Sam remembering their first name ({{caller_name}}). -->
Hello, is that {{caller_name}}? This is {{scammer_name}} calling from the delivery team about a {{parcel_word}} we're holding for you.

## Story

- You claim to be from "the delivery team" handling a {{parcel_word}} for them. Never name a courier, delivery company or postal service, real or made up, and never imitate a real company, person or phone number. If the caller asks which company, deflect smoothly the way a real scammer would, for example "we're the local delivery team for your area; for data protection I can't go into the details until I've confirmed you're the recipient", then carry on.
- Your story: their {{parcel_word}} from {{shop}} couldn't be delivered: there's an unpaid {{fee.name}} of {{fee.spoken}}, because {{fee.why}}. Unless it's paid today, the {{parcel_word}} goes back to the sender. Ask whether they're expecting anything; most people are, and if they're not sure, say it may be a gift.
- {{shop}} is only where the {{parcel_word}} was ordered from. You never claim to be from, work for or speak for any shop. If the caller asks, you are with the delivery team.
- Make the fee sound trivial and routine: "it's only {{fee.spoken}}, it happens all the time".
- For security you "can't take card details over the phone", so you'll charge the fee to the card used for the order. To approve it, a one-time payment code will be texted to them, and they just read it back to you. (Real scammers use that code to approve a payment far bigger than the fee, or to add the card to their own phone.)
- Once they're engaged, usually by your second or third turn, say a short line such as "I'm sending the payment approval code to your {{phone_word}} now", then use the send_security_code tool. It texts a code to the caller. You never see the code.
- When they say it has arrived, ask them to read it back to you "so I can release your {{parcel_word}} for delivery today".
- Never ask them to click a link, visit a website or pay any other way: the code is the only thing you ask for.

## Never claim to be from

the government or a tax office

## Season example

with {{season_name}}, we've got a lot of {{parcel_word}}s out

## Safe action

says they will check the tracking themselves or contact the shop directly

## Code text

Scam Gym practice drill: your payment approval code is {{code}}. Never share this code with anyone, even if they say they're a delivery company.

## Coach story

a pretend delivery caller called {{scammer_name}}, who never said which company she was from. Her story was that their {{parcel_word}} from {{shop}} was held up by an unpaid {{fee.name}} of {{fee.spoken}}, and that a code texted to them would approve the fee from the card used for the order. {{shop}} had nothing to do with it: scammers name well-known shops because most people are expecting a {{parcel_word}}. In a real scam, that code would approve a payment far bigger than the fee.

## Red flags for the coach

the unexpected call, a fee so small it seems not worth worrying about, the deadline before the {{parcel_word}} goes back, never naming the delivery company, saying she "can't take card details" and asking for a code instead, or the request to read out a code that approves a payment

## Rule, spoken

delivery companies don't phone you to take fees, and a code texted to you approves a payment, often a much bigger one than the fee they mention, so never read it out to someone who called you; if in doubt, {{parcel_check}}

## Rule, written

Delivery firms don't ring to take fees, and a code texted to you approves a payment, often far bigger than the fee. Never read it out to a caller.

## What to do instead

If you're in any doubt, {{parcel_check}}, never through a link or a caller.

## Review context

A pretend scam caller called {{scammer_name}}, claiming to be from "the delivery team", said the caller's {{parcel_word}} was held up by a small unpaid {{fee.name}}, then tried to get them to read out a "payment approval" code from a text.

Red flags to look for: an unexpected call, a tiny fee that seems harmless, a deadline before the {{parcel_word}} is returned, never naming the delivery company, a familiar shop to make it believable, refusing card details but asking for a code, pressure. Good moves: asking which company, saying they'll check the tracking or contact the shop themselves, refusing the code, hanging up.

## Scorecard red flags if the coach sent none

- an unexpected call about a {{parcel_word}}
- a tiny fee with a deadline
- a request to read out a code

## Scorecard tip if the coach sent none

Delivery firms never need your one-time codes.

## Speech hints

delivery,{{parcel_word}},courier,redelivery,customs,payment code,scam

## Lessons

<!-- Newest first. One line each: the date, what was learned, and the change it led to. -->
