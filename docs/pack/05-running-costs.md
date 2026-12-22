---
title: Running costs
subtitle: What one drill costs, what Scam Gym costs to keep live through judging, and why it stays cheap enough for a charity or a bank to run at scale.
status: "December 2026. Prices are Twilio's and Anthropic's published pay-as-you-go rates in US dollars."
---

# Running costs

<p class="lede">A five-minute drill to a UK mobile costs about 65 US cents, roughly 50p. The only fixed costs are a $1.15-a-month phone number and a $14.20-a-year domain name, because the server, which also serves the web page, runs on Cloudflare's free plan.</p>

<div class="stats">
<div class="stat"><b>$0.65</b><span>per five-minute drill to a UK mobile</span></div>
<div class="stat"><b>$2.33</b><span>a month in fixed costs</span></div>
<div class="stat"><b>$0</b><span>for the server, on Cloudflare's free plan</span></div>
<div class="stat"><b>£2,300</b><span>average loss per UK scam case</span></div>
</div>

## One drill, five minutes, to a UK mobile

This is the most expensive common case: the server rings a UK mobile from our US number and sends two texts (the code and the scorecard link).

![Cost of one five-minute drill to a UK mobile. Twilio Conversation Relay is over half the cost; Claude is a few cents; the server is free.](diagrams/cost-per-drill.svg)

The Claude figure is an estimate (see below); the other figures are Twilio's published rates.

Other cases are cheaper:

- **A US judge who rings our number:** receiving the call costs $0.0085 a minute, there are no texts (the code is shown on the try-it page), so a five-minute drill is about **$0.43**.
- **A drill in the browser:** Twilio's Voice JavaScript SDK costs $0.004 a minute and there are no texts, so a five-minute drill is about **$0.41**, from any country.
- **A shorter drill:** most of the cost scales with minutes, so a three-minute drill to a UK mobile is about **$0.45**.

### Why Claude costs so little

| Model | Job | Price per million tokens (word pieces), in / out |
| --- | --- | --- |
| Claude Haiku 5.5 | Plays Julie, then marks up the scorecard | $0.10 / $0.50 |
| Claude Sonnet 5.5 | Plays the coach | $2.00 / $10.00 |

A drill is a few thousand tokens per reply, and most of each request is the same instructions and conversation as the previous one, which **prompt caching** serves at a fraction of the price. Julie, who speaks most, runs on the cheapest model. We estimate 2 to 6 cents a drill.

## Fixed monthly costs

| Item | Cost | Notes |
| --- | --- | --- |
| Twilio US phone number | $1.15 a month | The drill number, +1 779 204 7816 |
| Cloudflare Workers, free plan | $0 | Its daily allowances cover a few hundred calls a day, well above our daily cap |
| Web page | $0 | Static files served by the same Cloudflare Worker |
| Domain name, scamgym.app | $14.20 a year | About $1.18 a month ($8.20 for the first year) |
| Anthropic API | Pay as you go | A dedicated workspace with a $20 monthly spending cap |
| **Total fixed** | **about $2.33 a month** | |

## Keeping it live through judging

Judging runs until mid-February 2027, and judges can call at any time. Three things keep the bill predictable:

1. **Caps:** at most 3 drills per number (or browser) per day and 25 drills a day in total. If all 25 were five-minute UK drills, that would be about $16 in a day; in practice it will be far less.
2. **Time limits:** a drill ends after 14 turns in the scam phase or 10 minutes overall.
3. **A judges' access code** on the try-it page, so the public button can't be used to drain the daily cap.

A realistic judging load (say 100 drills in total) costs around **$65**.

## At scale

| Drills a month | Twilio and Claude | Per drill |
| --- | --- | --- |
| 100 | about $65 | $0.65 |
| 1,000 | about $650 | $0.65 |
| 10,000 | about $6,500, plus Workers Paid at $5 a month | $0.65 |

For a bank or charity, the comparison that matters is the cost of a scam. In 2025, UK victims of authorised push payment fraud lost £576.4 million across 248,070 cases, about **£2,300 per case** on average ([UK Finance Annual Fraud Report 2026](https://www.ukfinance.org.uk/news-and-insight/press-release/fraud-report-2026-press-release)). **If one drill in a few thousand prevents one loss, the drills pay for themselves.**

## Where the money goes, and how we'd cut it

- **Conversation Relay is over half the cost.** It is also what makes the call sound natural, so it is money well spent. At scale, Twilio's volume pricing would apply.
- **Call minutes:** inbound calls cost less than outbound ones, and a local number in each country would cut international rates.
- **Texts:** the scorecard text could become optional for people who'd rather see it on the try-it page.
- **Claude:** already the smallest cost. Caching does most of the work.
- **Cloudflare:** the free plan's 10 milliseconds of computing per message is the only tight limit. If busy calls ever hit it, Workers Paid is $5 a month.

## Sources

<div class="small">

- Twilio Conversation Relay pricing: [twilio.com/en-us/products/conversational-ai/pricing](https://twilio.com/en-us/products/conversational-ai/pricing)
- Twilio voice pricing, US numbers and UK destinations: [twilio.com/en-us/voice/pricing/us](https://www.twilio.com/en-us/voice/pricing/us) and [twilio.com/en-us/voice/pricing/gb](https://www.twilio.com/en-us/voice/pricing/gb)
- Twilio Voice SDK (browser) calls: listed on [twilio.com/en-us/voice/pricing/us](https://www.twilio.com/en-us/voice/pricing/us)
- Twilio SMS pricing, UK: [twilio.com/en-us/sms/pricing/gb](https://www.twilio.com/en-us/sms/pricing/gb)
- Anthropic API pricing for Claude Haiku 5.5 and Claude Sonnet 5.5
- Cloudflare Workers free plan limits: [developers.cloudflare.com/workers/platform/limits](https://developers.cloudflare.com/workers/platform/limits/)

</div>
