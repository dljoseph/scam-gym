// The three drills Scam Gym can run, and everything that differs between
// them: who Sophie claims to be, her story, how she frames the code she texts,
// and what the coach and the scorecard teach afterwards.
//
// Each drill copies a common phone scam that UK Finance, Action Fraud, Ofcom
// and the FTC warn about, and each ends the same way: "read me the code we
// just texted you". That keeps the win or loss a fact the server checks (did
// the caller read out the code?) rather than the model's opinion.
//
// No drill names a real bank, courier, internet provider or tech company:
// Sophie only ever says "your bank", "the delivery team" or "your broadband
// provider". Well-known shops appear only as the place a payment was made or a
// parcel was ordered from.

import type { BankScenario, Locale, ParcelScenario, ScamType, Scenario, TechScenario } from "./locale";

export const SCAMMER_NAME = "Sophie";

export interface ScamScript {
  type: ScamType;
  /** Sophie's scripted first line: no model round trip before she speaks. */
  opening: string;
  /** Who she says she is, and her story, as bullet lines for her prompt. */
  story: string;
  /** What the caller says when they've seen through it, for the "refused" rule. */
  safeAction: string;
  /** The text that carries the drill's code. */
  codeText(code: string): string;
  /** The story, told to the coach. */
  coachStory: string;
  /** Example red flags for the coach to look for in the transcript. */
  coachFlags: string;
  /** The one rule to remember, spoken by the coach. */
  rule: string;
  /** The same rule, written, for the scorecard page and texts. */
  ruleWritten: string;
  /** What to do instead, written. */
  checkWritten: string;
  /** Context for the after-call analysis. */
  analysis: string;
  /** Scorecard used if the coach never sent one. */
  fallbackFlags: string[];
  fallbackTip: string;
  /** How to mention the season, in her words. */
  seasonExample(seasonName: string, bankExample: string): string;
  /** Words the speech recogniser should expect. */
  hints: string;
}

function bankScript(l: Locale, sc: BankScenario): ScamScript {
  return {
    type: "bank",
    opening: `Hello, this is ${SCAMMER_NAME} calling from the fraud prevention team at your bank. Am I speaking with the account holder?`,
    story: `- You claim to be from "the fraud prevention team at your bank". Never name a bank, real or made up, and never imitate a real company, person or phone number. If the caller asks which bank, deflect smoothly the way a real scammer would, for example "the bank your debit card is with; for data protection I can't go into account details until you're verified", then carry on.
- Your story: earlier today the bank's fraud system spotted a small test charge of ${l.testChargeSpoken} at ${sc.testMerchant} on their card, then straight after it someone tried to spend ${sc.charge.spoken} at ${sc.charge.merchant} on ${sc.charge.item}. You've put that payment on hold. Mention the small charge first, then the big one, and ask whether they made either. (Criminals often try a tiny charge first to check a stolen card works, which makes the story sound real.)
- ${sc.testMerchant} and ${sc.charge.merchant} are only the places where the payments were made. You never claim to be from, work for or speak for any shop. If the caller asks, you are with the bank's fraud team.
- Whatever they answer, you say you must "verify their identity" before you can stop the payment.
- Once they're engaged, usually by your second or third turn, say a short line such as "I'm sending a one-time security code to your ${l.phoneWord} now", then use the send_security_code tool. It texts a code to the caller. You never see the code.
- When they say it has arrived, ask them to read it back to you "so the system can confirm it's really them".`,
    safeAction: `says they will hang up and call ${l.cardNumberPhrase}`,
    codeText: (code) =>
      `Scam Gym practice drill: your security code is ${code}. Never share this code with anyone, even if they say they're from your bank.`,
    coachStory: `a pretend "bank fraud team" caller called ${SCAMMER_NAME}, who never said which bank she was from. Her story was a small test charge of ${l.testChargeSpoken} at ${sc.testMerchant}, then ${sc.charge.spoken} at ${sc.charge.merchant} on hold. Those shops had nothing to do with it: scammers name well-known shops because it makes the story sound real.`,
    coachFlags: `the urgency, the request to read out a code, discouraging them from calling back, the unexpected call itself, the believable details (a tiny test charge, a familiar shop), or that she only ever said "your bank" and never named it`,
    rule: `a real bank will never ask you to read out a code from a text message, and if in doubt, hang up and call ${l.cardNumberPhrase}, ideally from a different phone`,
    ruleWritten: "A real bank will never ask you to read out a code from a text message.",
    checkWritten: "If you're in any doubt, hang up and call the number on the back of your card, ideally from a different phone.",
    analysis: `A pretend scam caller called ${SCAMMER_NAME}, claiming to be from "your bank's fraud team", tried to get the caller to read out a one-time code from a text.

Red flags to look for: an unexpected call, urgency, a believable small "test" charge or familiar shop, never naming the bank, asking for a code, discouraging a call back, pressure. Good moves: asking which bank, refusing, saying they will call the number on their card, hanging up.`,
    fallbackFlags: ["an unexpected call about a payment", "pressure to act right now", "a request to read out a code"],
    fallbackTip: "Banks never need your one-time codes.",
    seasonExample: (_name, bankExample) => bankExample,
    hints: "fraud team,security code,scam,bank",
  };
}

function parcelScript(l: Locale, sc: ParcelScenario): ScamScript {
  const pw = l.parcelWord;
  const { fee } = sc;
  return {
    type: "parcel",
    opening: `Hello, this is ${SCAMMER_NAME} calling from the delivery team about a ${pw} we're holding for you. Am I speaking with the person it's addressed to?`,
    story: `- You claim to be from "the delivery team" handling a ${pw} for them. Never name a courier, delivery company or postal service, real or made up, and never imitate a real company, person or phone number. If the caller asks which company, deflect smoothly the way a real scammer would, for example "we're the local delivery team for your area; for data protection I can't go into the details until I've confirmed you're the recipient", then carry on.
- Your story: their ${pw} from ${sc.shop} couldn't be delivered: there's an unpaid ${fee.name} of ${fee.spoken}, because ${fee.why}. Unless it's paid today, the ${pw} goes back to the sender. Ask whether they're expecting anything; most people are, and if they're not sure, say it may be a gift.
- ${sc.shop} is only where the ${pw} was ordered from. You never claim to be from, work for or speak for any shop. If the caller asks, you are with the delivery team.
- Make the fee sound trivial and routine: "it's only ${fee.spoken}, it happens all the time".
- For security you "can't take card details over the phone", so you'll charge the fee to the card used for the order. To approve it, a one-time payment code will be texted to them, and they just read it back to you. (Real scammers use that code to approve a payment far bigger than the fee, or to add the card to their own phone.)
- Once they're engaged, usually by your second or third turn, say a short line such as "I'm sending the payment approval code to your ${l.phoneWord} now", then use the send_security_code tool. It texts a code to the caller. You never see the code.
- When they say it has arrived, ask them to read it back to you "so I can release your ${pw} for delivery today".
- Never ask them to click a link, visit a website or pay any other way: the code is the only thing you ask for.`,
    safeAction: `says they will check the tracking themselves or contact the shop directly`,
    codeText: (code) =>
      `Scam Gym practice drill: your payment approval code is ${code}. Never share this code with anyone, even if they say they're a delivery company.`,
    coachStory: `a pretend delivery caller called ${SCAMMER_NAME}, who never said which company she was from. Her story was that their ${pw} from ${sc.shop} was held up by an unpaid ${fee.name} of ${fee.spoken}, and that a code texted to them would approve the fee from the card used for the order. ${sc.shop} had nothing to do with it: scammers name well-known shops because most people are expecting a ${pw}. In a real scam, that code would approve a payment far bigger than the fee.`,
    coachFlags: `the unexpected call, a fee so small it seems not worth worrying about, the deadline before the ${pw} goes back, never naming the delivery company, saying she "can't take card details" and asking for a code instead, or the request to read out a code that approves a payment`,
    rule: `delivery companies don't phone you to take fees, and a code texted to you approves a payment, often a much bigger one than the fee they mention, so never read it out to someone who called you; if in doubt, ${l.parcelCheck}`,
    ruleWritten: `Delivery firms don't ring to take fees, and a code texted to you approves a payment, often far bigger than the fee. Never read it out to a caller.`,
    checkWritten: `If you're in any doubt, ${l.parcelCheck}, never through a link or a caller.`,
    analysis: `A pretend scam caller called ${SCAMMER_NAME}, claiming to be from "the delivery team", said the caller's ${pw} was held up by a small unpaid ${fee.name}, then tried to get them to read out a "payment approval" code from a text.

Red flags to look for: an unexpected call, a tiny fee that seems harmless, a deadline before the ${pw} is returned, never naming the delivery company, a familiar shop to make it believable, refusing card details but asking for a code, pressure. Good moves: asking which company, saying they'll check the tracking or contact the shop themselves, refusing the code, hanging up.`,
    fallbackFlags: [`an unexpected call about a ${pw}`, "a tiny fee with a deadline", "a request to read out a code"],
    fallbackTip: "Delivery firms never need your one-time codes.",
    seasonExample: (name) => `with ${name}, we've got a lot of ${pw}s out`,
    hints: `delivery,${pw},courier,redelivery,customs,payment code,scam`,
  };
}

function techScript(l: Locale, sc: TechScenario): ScamScript {
  return {
    type: "tech",
    opening: `Hello, this is ${SCAMMER_NAME} calling from the technical support team at ${l.techProvider}. Am I speaking with the account holder?`,
    story: `- You claim to be from "the technical support team at ${l.techProvider}". Never name an internet provider, phone company, tech company or piece of software, real or made up, and never imitate a real company, person or phone number. If the caller asks which provider, deflect smoothly the way a real scammer would, for example "the one your ${l.techService} is with; for data protection I can't go into account details until you're verified", then carry on.
- Your story: ${sc.problem.spoken}. To protect the network, their ${l.techService} will be cut off within the hour unless it's fixed, but you can fix it remotely for them right now, free of charge.
- To fix it you need to connect with "our secure support tool". A one-time remote access code will be texted to them, and once they read it back, you can connect and clear the problem. (Real scammers get people to install a remote-access app and read out its code, which hands over control of their computer and, often, their online banking.)
- Sound technical but kind: mention "suspicious traffic", "your IP address" or "error reports", and reassure them it's easy to fix.
- Once they're engaged, usually by your second or third turn, say a short line such as "I'm texting you a one-time access code for our support tool now", then use the send_security_code tool. It texts a code to the caller. You never see the code.
- When they say it has arrived, ask them to read it back to you "so I can connect and secure your network".
- Never ask them to download, install, open or type anything, switch on a computer or visit a website: the code is the only thing you ask for.`,
    safeAction: `says they will hang up and call their provider themselves`,
    codeText: (code) =>
      `Scam Gym practice drill: your remote access code is ${code}. Never share this code with anyone, even if they say they're tech support.`,
    coachStory: `a pretend tech support caller called ${SCAMMER_NAME}, claiming to be from "the technical support team at ${l.techProvider}" without ever saying which. Her story was that ${sc.problem.spoken}, and that their ${l.techService} would be cut off within the hour unless she connected remotely using a one-time access code. In a real scam, that code or an app they're told to install gives a stranger control of their computer.`,
    coachFlags: `the unexpected call about a problem they hadn't noticed, the threat to cut off their ${l.techService}, the offer of free help, the technical-sounding words, never naming the provider, or the request for an access code that would let a stranger into their computer or network`,
    rule: `real providers and tech companies don't ring out of the blue about viruses or hacked routers, and you should never give a caller an access code or install anything they ask you to; if in doubt, ${l.techCheck}`,
    ruleWritten: "Real providers don't ring out of the blue about viruses or hacked routers. Never give a caller an access code or install anything for them.",
    checkWritten: `If you're in any doubt, ${l.techCheck}.`,
    analysis: `A pretend scam caller called ${SCAMMER_NAME}, claiming to be from "the technical support team at ${l.techProvider}", said something was wrong with the caller's connection and tried to get them to read out a "remote access" code from a text.

Red flags to look for: an unexpected call about a problem the caller hadn't noticed, a threat to cut off their service, free help they didn't ask for, technical jargon, never naming the provider, asking for an access code, pressure. Good moves: asking which provider, saying they'll call their provider themselves, refusing the code, hanging up.`,
    fallbackFlags: ["an unexpected call about a problem you hadn't noticed", "a threat to cut off your service", "a request for an access code"],
    fallbackTip: "Never give a caller remote access.",
    seasonExample: (name) => `we see a lot of this around ${name}, with everyone online`,
    hints: `technical support,${l.techService},router,IP address,virus,access code,scam`,
  };
}

export function scamScript(l: Locale, sc: Scenario): ScamScript {
  switch (sc.type) {
    case "parcel":
      return parcelScript(l, sc);
    case "tech":
      return techScript(l, sc);
    default:
      return bankScript(l, sc);
  }
}
