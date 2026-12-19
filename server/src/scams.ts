// The three drills Scam Gym can run, and everything that differs between
// them: who Julie claims to be, her story, how she frames the code she texts,
// and what the coach and the scorecard teach afterwards.
//
// The words live in each drill's skill file (agent/skills/<drill>/SKILL.md);
// this module picks the file and fills in the call's details.
//
// Each drill copies a common phone scam that UK Finance, Action Fraud, Ofcom
// and the FTC warn about, and each ends the same way: "read me the code we
// just texted you". That keeps the win or loss a fact the server checks (did
// the caller read out the code?) rather than the model's opinion.
//
// No drill names a real bank, courier, internet provider or tech company:
// Julie only ever says "your bank", "the delivery team" or "your broadband
// provider". Well-known shops appear only as the place a payment was made or a
// parcel was ordered from.

import { DRILL_SKILLS, fill, list, meta } from "./agent";
import type { Vars } from "./agent-files";
import type { Locale, ScamType, Scenario } from "./locale";

/** Julie's name, from agent/identity/julie.md. */
export const SCAMMER_NAME = meta("identity/julie.md", "name");

export interface ScamScript {
  type: ScamType;
  /** Julie's scripted first line: no model round trip before she speaks. */
  opening: string;
  /** Who she says she is, and her story, as bullet lines for her prompt. */
  story: string;
  /** Who she must never claim to be, besides the drill's own kind of company. */
  neverClaim: string;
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
  seasonExample(seasonName: string, defaultExample: string): string;
  /** Words the speech recogniser should expect. */
  hints: string;
}

/** The placeholders a drill's skill file can use, for this locale and story. */
export function drillVars(l: Locale, sc: Scenario): Vars {
  const common: Vars = {
    scammer_name: SCAMMER_NAME,
    phone_word: l.phoneWord,
    card_number_phrase: l.cardNumberPhrase,
  };
  switch (sc.type) {
    case "parcel":
      return { ...common, parcel_word: l.parcelWord, parcel_check: l.parcelCheck, shop: sc.shop, fee: sc.fee };
    case "tech":
      return { ...common, tech_provider: l.techProvider, tech_service: l.techService, tech_check: l.techCheck, problem: sc.problem };
    default:
      return { ...common, test_charge: l.testChargeSpoken, test_merchant: sc.testMerchant, charge: sc.charge };
  }
}

/**
 * Julie's scripted first line. For a returning caller who agreed to Sam
 * remembering their first name, she asks for them by it, as real scammers
 * often can.
 */
export function openingLine(l: Locale, sc: Scenario, callerName?: string): string {
  const type: ScamType = sc.type === "parcel" || sc.type === "tech" ? sc.type : "bank";
  const vars = drillVars(l, sc);
  return callerName
    ? fill(DRILL_SKILLS[type], "Opening line with a name", { ...vars, caller_name: callerName })
    : fill(DRILL_SKILLS[type], "Opening line", vars);
}

export function scamScript(l: Locale, sc: Scenario): ScamScript {
  const type: ScamType = sc.type === "parcel" || sc.type === "tech" ? sc.type : "bank";
  const path = DRILL_SKILLS[type];
  const vars = drillVars(l, sc);
  const f = (heading: string, extra: Vars = {}) => fill(path, heading, { ...vars, ...extra });
  return {
    type,
    opening: f("Opening line"),
    story: f("Story"),
    neverClaim: f("Never claim to be from"),
    safeAction: f("Safe action"),
    codeText: (code) => f("Code text", { code }),
    coachStory: f("Coach story"),
    coachFlags: f("Red flags for the coach"),
    rule: f("Rule, spoken"),
    ruleWritten: f("Rule, written"),
    checkWritten: f("What to do instead"),
    analysis: f("Review context"),
    fallbackFlags: list(path, "Scorecard red flags if the coach sent none", vars),
    fallbackTip: f("Scorecard tip if the coach sent none"),
    seasonExample: (seasonName, defaultExample) => f("Season example", { season_name: seasonName, default_example: defaultExample }),
    hints: f("Speech hints"),
  };
}
