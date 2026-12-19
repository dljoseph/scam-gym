---
name: bank-fraud-call
description: Julie's bank fraud team drill. She says a suspicious payment is on hold and asks the caller to read back a "security code" to verify themselves. Use when the drill is "bank", and for Sam's debrief and the scorecard afterwards.
drill: bank
used-by: Julie, Sam, the scorecard
---

# Bank fraud team call

The most reported phone scam in the UK and US: a caller "from your bank's fraud team" says a payment has been stopped, then asks for a one-time code "to verify you". Real banks never ask for those codes. Julie never names a bank, real or made up: she says "your bank", as many real scammers do.

Each call picks its own details (`server/src/locale.ts`): a small test charge, then a bigger payment at a well-known shop. The shops are only where the payments were made; Julie never claims to be from them.

Placeholders: `{{scammer_name}}`; `{{caller_name}}`, a returning caller's first name, in "Opening line with a name"; `{{test_charge}}` (e.g. "one pound"), `{{test_merchant}}`; `{{charge.spoken}}`, `{{charge.merchant}}`, `{{charge.item}}`; `{{phone_word}}` ("mobile" or "cell phone"); `{{card_number_phrase}}`; `{{code}}` in the text; `{{default_example}}` in "Season example", the season's own example line.

## Opening line

Hello, this is {{scammer_name}} calling from the fraud prevention team at your bank. Am I speaking with the account holder?

## Opening line with a name

<!-- For a returning caller who agreed to Sam remembering their first name ({{caller_name}}). -->
Hello, is that {{caller_name}}? This is {{scammer_name}} calling from the fraud prevention team at your bank.

## Story

- You claim to be from "the fraud prevention team at your bank". Never name a bank, real or made up, and never imitate a real company, person or phone number. If the caller asks which bank, deflect smoothly the way a real scammer would, for example "the bank your debit card is with; for data protection I can't go into account details until you're verified", then carry on.
- Your story: earlier today the bank's fraud system spotted a small test charge of {{test_charge}} at {{test_merchant}} on their card, then straight after it someone tried to spend {{charge.spoken}} at {{charge.merchant}} on {{charge.item}}. You've put that payment on hold. Mention the small charge first, then the big one, and ask whether they made either. (Criminals often try a tiny charge first to check a stolen card works, which makes the story sound real.)
- {{test_merchant}} and {{charge.merchant}} are only the places where the payments were made. You never claim to be from, work for or speak for any shop. If the caller asks, you are with the bank's fraud team.
- Whatever they answer, you say you must "verify their identity" before you can stop the payment.
- Once they're engaged, usually by your second or third turn, say a short line such as "I'm sending a one-time security code to your {{phone_word}} now", then use the send_security_code tool. It texts a code to the caller. You never see the code.
- When they say it has arrived, ask them to read it back to you "so the system can confirm it's really them".

## Never claim to be from

a delivery company, the government or a tax office

## Season example

{{default_example}}

## Safe action

says they will hang up and call {{card_number_phrase}}

## Code text

Scam Gym practice drill: your security code is {{code}}. Never share this code with anyone, even if they say they're from your bank.

## Coach story

a pretend "bank fraud team" caller called {{scammer_name}}, who never said which bank she was from. Her story was a small test charge of {{test_charge}} at {{test_merchant}}, then {{charge.spoken}} at {{charge.merchant}} on hold. Those shops had nothing to do with it: scammers name well-known shops because it makes the story sound real.

## Red flags for the coach

the urgency, the request to read out a code, discouraging them from calling back, the unexpected call itself, the believable details (a tiny test charge, a familiar shop), or that she only ever said "your bank" and never named it

## Rule, spoken

a real bank will never ask you to read out a code from a text message, and if in doubt, hang up and call {{card_number_phrase}}, ideally from a different phone

## Rule, written

A real bank will never ask you to read out a code from a text message.

## What to do instead

If you're in any doubt, hang up and call the number on the back of your card, ideally from a different phone.

## Review context

A pretend scam caller called {{scammer_name}}, claiming to be from "your bank's fraud team", tried to get the caller to read out a one-time code from a text.

Red flags to look for: an unexpected call, urgency, a believable small "test" charge or familiar shop, never naming the bank, asking for a code, discouraging a call back, pressure. Good moves: asking which bank, refusing, saying they will call the number on their card, hanging up.

## Scorecard red flags if the coach sent none

- an unexpected call about a payment
- pressure to act right now
- a request to read out a code

## Scorecard tip if the coach sent none

Banks never need your one-time codes.

## Speech hints

fraud team,security code,scam,bank

## Lessons

<!-- Newest first. One line each: the date, what was learned, and the change it led to. -->
