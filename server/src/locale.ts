// Per-country details for a drill. The country comes from the number being
// drilled: +1 numbers get American English, dollars and US advice; everything
// else (in practice +44) gets British English, pounds and UK advice.
//
// No locale names a bank. The scammer only ever says "your bank", which real
// scammers often do too, and the coach points it out as a red flag.

export type Region = "GB" | "US";

export interface Locale {
  region: Region;
  /** BCP 47 code for speech recognition and text-to-speech. */
  language: "en-GB" | "en-US";
  /** How the spoken English should sound, for the prompts. */
  english: string;
  /** The suspicious payment, written the way it is spoken. */
  amountSpoken: string;
  /** The same amount for the scorecard text. */
  amountWritten: string;
  /** What people call their phone. */
  phoneWord: string;
  /** What to call the card's helpline number. */
  cardNumberPhrase: string;
  /** Local ways to get safe help, spoken by the coach. */
  safeHelp: string;
}

export const LOCALES: Record<Region, Locale> = {
  GB: {
    region: "GB",
    language: "en-GB",
    english: "natural, everyday British English, the way someone in a UK call centre talks",
    amountSpoken: "one thousand, two hundred and forty-nine pounds and ninety-nine pence",
    amountWritten: "£1,249.99",
    phoneWord: "mobile",
    cardNumberPhrase: "the number on the back of your card",
    safeHelp:
      "In the UK, they can call one-five-nine to reach their own bank safely, and report scam texts by forwarding them to seven-seven-two-six.",
  },
  US: {
    region: "US",
    language: "en-US",
    english: "natural, everyday American English, the way someone in a US call center talks",
    amountSpoken: "one thousand, two hundred forty-nine dollars and ninety-nine cents",
    amountWritten: "$1,249.99",
    phoneWord: "cell phone",
    cardNumberPhrase: "the number on the back of your card",
    safeHelp:
      "In the US, they can report scam texts by forwarding them to seven-seven-two-six, and report fraud to the Federal Trade Commission at report fraud dot F T C dot gov.",
  },
};

export function regionFor(phoneNumber: string): Region {
  return phoneNumber.startsWith("+1") ? "US" : "GB";
}

export function localeFor(phoneNumber: string): Locale {
  return LOCALES[regionFor(phoneNumber)];
}
