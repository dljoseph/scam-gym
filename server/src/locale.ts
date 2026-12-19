// Per-country details for a drill. The country comes from the number being
// drilled: +1 numbers get American English, dollars and US advice; everything
// else (in practice +44) gets British English, pounds and UK advice.
//
// No locale names a bank. The scammer only ever says "your bank", which real
// scammers often do too, and the coach points it out as a red flag.
//
// The suspicious payments do name well-known shops, the way real scam calls
// do ("a payment at Amazon"). The scammer only ever names them as the place a
// payment was made, and never claims to be from or speak for any shop.

import type { TimeOfYear } from "./season";

export type Region = "GB" | "US";

/** A suspicious payment the scammer says is on hold. */
export interface Charge {
  merchant: string;
  /** What was bought, as the scammer would say it. */
  item: string;
  /** The amount, written the way it is spoken. */
  spoken: string;
  /** The same amount for the scorecard text. */
  written: string;
}

export interface Locale {
  region: Region;
  /** BCP 47 code for speech recognition and text-to-speech. */
  language: "en-GB" | "en-US";
  /** How the spoken English should sound, for the prompts. */
  english: string;
  /** An example amount, written the way it is spoken (for the speech rules). */
  amountSpoken: string;
  /** The small "test" charge scammers say came first, as spoken. */
  testChargeSpoken: string;
  /** The same, written, for the scorecard page. */
  testChargeWritten: string;
  /** Shops the small test charge can come from. */
  testMerchants: string[];
  /** The big payments on hold; one is picked per call. */
  charges: Charge[];
  /** What people call their phone. */
  phoneWord: string;
  /** What to call the card's helpline number. */
  cardNumberPhrase: string;
  /** Local ways to get safe help, spoken by the coach. */
  safeHelp: string;
  /** The same help, written, for the scorecard page. */
  safeHelpWritten: string;
}

export const LOCALES: Record<Region, Locale> = {
  GB: {
    region: "GB",
    language: "en-GB",
    english: "natural, everyday British English, the way someone in a UK call centre talks",
    amountSpoken: "six hundred and forty-nine pounds ninety-nine",
    testChargeSpoken: "one pound",
    testChargeWritten: "£1.00",
    testMerchants: ["Amazon", "Apple", "Argos", "Tesco"],
    charges: [
      { merchant: "Amazon", item: "a new iPhone", spoken: "six hundred and forty-nine pounds ninety-nine", written: "£649.99" },
      { merchant: "Amazon", item: "a new iPhone", spoken: "six hundred and forty-nine pounds ninety-nine", written: "£649.99" },
      { merchant: "the Apple Store", item: "a new iPad", spoken: "seven hundred and forty-nine pounds", written: "£749.00" },
      { merchant: "Currys", item: "a sixty-five-inch television", spoken: "eight hundred and ninety-nine pounds", written: "£899.00" },
      { merchant: "Argos", item: "a games console bundle", spoken: "four hundred and seventy-nine pounds ninety-nine", written: "£479.99" },
      { merchant: "John Lewis", item: "a laptop", spoken: "eight hundred and forty-nine pounds", written: "£849.00" },
      { merchant: "Tesco", item: "gift cards", spoken: "five hundred pounds", written: "£500.00" },
    ],
    phoneWord: "mobile",
    cardNumberPhrase: "the number on the back of your card",
    safeHelp:
      "In the UK, they can call one-five-nine to reach their own bank safely, and report scam texts by forwarding them to seven-seven-two-six.",
    safeHelpWritten:
      "In the UK, call 159 to reach your own bank safely, and forward scam texts to 7726.",
  },
  US: {
    region: "US",
    language: "en-US",
    english: "natural, everyday American English, the way someone in a US call center talks",
    amountSpoken: "six hundred forty-nine dollars and ninety-nine cents",
    testChargeSpoken: "one dollar",
    testChargeWritten: "$1.00",
    testMerchants: ["Amazon", "Apple", "Walmart", "Target"],
    charges: [
      { merchant: "Amazon", item: "a new iPhone", spoken: "six hundred forty-nine dollars and ninety-nine cents", written: "$649.99" },
      { merchant: "Amazon", item: "a new iPhone", spoken: "six hundred forty-nine dollars and ninety-nine cents", written: "$649.99" },
      { merchant: "the Apple Store", item: "a new iPad", spoken: "seven hundred forty-nine dollars", written: "$749.00" },
      { merchant: "Best Buy", item: "a sixty-five-inch TV", spoken: "eight hundred ninety-nine dollars and ninety-nine cents", written: "$899.99" },
      { merchant: "Walmart", item: "gift cards", spoken: "five hundred dollars", written: "$500.00" },
      { merchant: "Target", item: "a game console bundle", spoken: "four hundred seventy-nine dollars and ninety-nine cents", written: "$479.99" },
      { merchant: "Macy's", item: "a designer handbag", spoken: "six hundred eighty-nine dollars", written: "$689.00" },
    ],
    phoneWord: "cell phone",
    cardNumberPhrase: "the number on the back of your card",
    safeHelp:
      "In the US, they can report scam texts by forwarding them to seven-seven-two-six, and report fraud to the Federal Trade Commission at report fraud dot F T C dot gov.",
    safeHelpWritten:
      "In the US, forward scam texts to 7726, and report fraud to the Federal Trade Commission at reportfraud.ftc.gov.",
  },
};

export function regionFor(phoneNumber: string): Region {
  return phoneNumber.startsWith("+1") ? "US" : "GB";
}

export function localeFor(phoneNumber: string): Locale {
  return LOCALES[regionFor(phoneNumber)];
}

/** The story for one call: a small test charge, then a big payment on hold. */
export interface Scenario {
  testMerchant: string;
  charge: Charge;
  /** Today's date and season, set when the call starts. */
  when?: TimeOfYear;
}

/**
 * Pick this call's payments. Amazon is listed twice, so it comes up most
 * often; the test charge is from a different shop from the big payment.
 */
export function pickScenario(l: Locale, random: () => number = Math.random): Scenario {
  const pick = <T>(list: T[]): T => list[Math.min(list.length - 1, Math.floor(random() * list.length))];
  const charge = pick(l.charges);
  const others = l.testMerchants.filter((m) => !charge.merchant.includes(m));
  return { testMerchant: pick(others.length ? others : l.testMerchants), charge };
}
