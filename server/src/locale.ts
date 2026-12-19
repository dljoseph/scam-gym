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

/** The three drills. Each is a common phone scam that ends with "read me the code". */
export type ScamType = "bank" | "parcel" | "tech";
export const SCAM_TYPES: ScamType[] = ["bank", "parcel", "tech"];

export function isScamType(value: unknown): value is ScamType {
  return typeof value === "string" && (SCAM_TYPES as string[]).includes(value);
}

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

/** An unpaid fee the fake courier says is holding up a delivery. */
export interface ParcelFee {
  /** What the fee is called, e.g. "redelivery fee". */
  name: string;
  /** Why it's due, as the scammer would say it. */
  why: string;
  spoken: string;
  written: string;
}

/** What the fake tech support caller says is wrong. */
export interface TechProblem {
  /** As the scammer would say it. */
  spoken: string;
  /** A short version for the scorecard page. */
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

  // Parcel delivery fee drill
  /** "parcel" or "package". */
  parcelWord: string;
  /** Shops the parcel is from (as the place it was ordered, never the caller's employer). */
  parcelShops: string[];
  parcelFees: ParcelFee[];
  /** The safe way to check a delivery, spoken to the caller. */
  parcelCheck: string;

  // Fake tech support drill
  /** Who she claims to work for: never a named company. */
  techProvider: string;
  /** What gets "cut off": "broadband" or "internet service". */
  techService: string;
  techProblems: TechProblem[];
  /** The safe way to check with the provider, spoken to the caller. */
  techCheck: string;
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
    parcelWord: "parcel",
    parcelShops: ["Amazon", "Amazon", "ASOS", "Next", "John Lewis", "Argos"],
    parcelFees: [
      { name: "redelivery fee", why: "the first delivery attempt was missed", spoken: "one pound forty-five", written: "£1.45" },
      { name: "customs charge", why: "it came from a warehouse outside the UK", spoken: "two pounds ninety-nine", written: "£2.99" },
      { name: "postage top-up", why: "the parcel was underweighed at the depot", spoken: "one pound twenty", written: "£1.20" },
    ],
    parcelCheck: "check the tracking yourself on the shop's own website or app",
    techProvider: "your broadband provider",
    techService: "broadband",
    techProblems: [
      {
        spoken: "your router has been flagged sending suspicious traffic, which usually means hackers have got into your home network",
        written: "hackers had got into your router",
      },
      {
        spoken: "your IP address has been compromised and criminals overseas are using your connection",
        written: "criminals were using your internet connection",
      },
      {
        spoken: "a device on your connection is sending error reports that show it's infected with a virus",
        written: "a device on your connection had a virus",
      },
    ],
    techCheck: "hang up and call your provider on the number on your bill or their own website",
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
    parcelWord: "package",
    parcelShops: ["Amazon", "Amazon", "Target", "Walmart", "Best Buy"],
    parcelFees: [
      { name: "redelivery fee", why: "the first delivery attempt was missed", spoken: "a dollar ninety-nine", written: "$1.99" },
      { name: "address correction fee", why: "the address on the label was incomplete", spoken: "two dollars ninety-nine", written: "$2.99" },
      { name: "postage charge", why: "the package was underweighed at the depot", spoken: "a dollar fifty", written: "$1.50" },
    ],
    parcelCheck: "check the tracking yourself on the store's own website or app",
    techProvider: "your internet provider",
    techService: "internet service",
    techProblems: [
      {
        spoken: "your router has been flagged sending suspicious traffic, which usually means hackers have gotten into your home network",
        written: "hackers had gotten into your router",
      },
      {
        spoken: "your IP address has been compromised and criminals overseas are using your connection",
        written: "criminals were using your internet connection",
      },
      {
        spoken: "a device on your connection is sending error reports that show it's infected with a virus",
        written: "a device on your connection had a virus",
      },
    ],
    techCheck: "hang up and call your provider on the number on your bill or their own website",
  },
};

export function regionFor(phoneNumber: string): Region {
  return phoneNumber.startsWith("+1") ? "US" : "GB";
}

/** The caller's locale: from their number, or the country a browser caller chose. */
export function localeFor(phoneNumber: string, region?: Region): Locale {
  return LOCALES[region ?? regionFor(phoneNumber)];
}

/** The bank drill: a small test charge, then a big payment on hold. */
export interface BankScenario {
  type: "bank";
  testMerchant: string;
  charge: Charge;
  when?: TimeOfYear;
}

/** The parcel drill: a delivery held up by a small unpaid fee. */
export interface ParcelScenario {
  type: "parcel";
  shop: string;
  fee: ParcelFee;
  when?: TimeOfYear;
}

/** The tech support drill: a "problem" with the caller's connection. */
export interface TechScenario {
  type: "tech";
  problem: TechProblem;
  when?: TimeOfYear;
}

/** The story for one call. `when` (today's date and season) is set when the call starts. */
export type Scenario = BankScenario | ParcelScenario | TechScenario;

/**
 * Pick this call's story. With no type given, each drill is equally likely.
 * In the bank drill Amazon is listed twice, so it comes up most often, and the
 * test charge is from a different shop from the big payment.
 */
export function pickScenario(l: Locale, random: () => number = Math.random, type?: ScamType): Scenario {
  const pick = <T>(list: T[]): T => list[Math.min(list.length - 1, Math.floor(random() * list.length))];
  const kind = type ?? pick(SCAM_TYPES);
  switch (kind) {
    case "parcel":
      return { type: "parcel", shop: pick(l.parcelShops), fee: pick(l.parcelFees) };
    case "tech":
      return { type: "tech", problem: pick(l.techProblems) };
    case "bank": {
      const charge = pick(l.charges);
      const others = l.testMerchants.filter((m) => !charge.merchant.includes(m));
      return { type: "bank", testMerchant: pick(others.length ? others : l.testMerchants), charge };
    }
  }
}
