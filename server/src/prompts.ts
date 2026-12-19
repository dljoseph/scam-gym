// The instructions for the two characters on a Scam Gym call, built from the
// agent's Markdown files (agent/identity and agent/skills at the root of the
// repository). This module only fills in each call's details: the words
// themselves live in those files.
//
// Every name and number is fictional, and no bank, courier or provider is ever
// named: the scammer says "your bank", "the delivery team" or "your broadband
// provider", as real scammers often do. The scam patterns follow the
// impersonation scripts that UK Finance, Action Fraud, the FCA and the FTC
// describe in their public fraud-awareness guidance.

import { fill, has, meta } from "./agent";
import type { Locale, Scenario } from "./locale";
import { SCAMMER_NAME, scamScript, type ScamScript } from "./scams";

export { SCAMMER_NAME };
/** The coach's name, from agent/identity/sam.md. */
export const COACH_NAME = meta("identity/sam.md", "name");

function speechRules(l: Locale): string {
  return fill("identity/voice.md", "Speech rules", { english: l.english, amount_spoken: l.amountSpoken });
}

function timeOfYearLine(sc: Scenario, script: ScamScript): string {
  if (!sc.when) return "";
  const s = sc.when.season;
  return (
    fill("identity/julie.md", "Time of year", {
      today: sc.when.today,
      season: s,
      season_example: s ? script.seasonExample(s.name, s.example) : "",
      never_claim: script.neverClaim,
    }) + "\n"
  );
}

/** Wraps an optional note so it sits as its own paragraph before the speech rules. */
const paragraph = (note?: string) => (note ? `${note}\n\n` : "");

/** Julie's instructions. `returningCaller` is the note on a caller Scam Gym remembers (memory.ts). */
export function scammerSystemPrompt(l: Locale, sc: Scenario, returningCaller?: string, learned?: string): string {
  const script = scamScript(l, sc);
  return fill("identity/julie.md", "System prompt", {
    scammer_name: SCAMMER_NAME,
    story: script.story,
    time_of_year: timeOfYearLine(sc, script),
    safe_action: script.safeAction,
    learned: paragraph(learned),
    returning_caller: paragraph(returningCaller),
    speech_rules: speechRules(l),
  });
}

export type DrillOutcome =
  | "gave_code" // the caller read the code out: the scammer won
  | "refused" // the caller saw through it: the caller won
  | "stopped" // the drill was stopped on request or for safety
  | "timed_out" // the drill ran too long without a result
  | "hung_up"; // the caller hung up during the scam: the caller won

export const DRILL_OUTCOMES: DrillOutcome[] = ["gave_code", "refused", "stopped", "timed_out", "hung_up"];

export function outcomeSummary(outcome: DrillOutcome): string {
  return fill("skills/debrief/SKILL.md", `Outcome: ${outcome}`);
}

export interface CoachMemory {
  /** The note on a caller Scam Gym remembers, if they have practised before. */
  returningCaller?: string;
  /** Set when Scam Gym remembers callers: how many days, for Sam to tell them. */
  memoryDays?: number;
  /** The first name already remembered for this caller, if any (so Sam doesn't ask again). */
  name?: string;
  /** What earlier debriefs of this drill have taught Sam (lessons.ts). */
  learned?: string;
  /** A drill from the browser: the scorecard link appears on the page instead of by text. */
  browser?: boolean;
}

export function coachSystemPrompt(l: Locale, sc: Scenario, outcome: DrillOutcome, transcript: string, memory: CoachMemory = {}): string {
  const script = scamScript(l, sc);
  const debriefSteps = fill("skills/debrief/SKILL.md", "Steps", {
    scammer_name: SCAMMER_NAME,
    coach_flags: script.coachFlags,
    rule: script.rule,
    safe_help: l.safeHelp,
    browser: memory.browser ? "yes" : "",
    memory_note: memory.memoryDays ? fill("memory/caller-notes.md", "Telling the caller", { days: memory.memoryDays, name: memory.name ?? "" }) : "",
  });
  return fill("identity/sam.md", "System prompt", {
    coach_name: COACH_NAME,
    coach_story: script.coachStory,
    season: sc.when?.season,
    outcome_summary: outcomeSummary(outcome),
    debrief_steps: debriefSteps,
    learned: paragraph(memory.learned),
    returning_caller: paragraph(memory.returningCaller),
    speech_rules: speechRules(l),
    transcript,
  });
}

/** The after-call review's instructions (agent/skills/scorecard-review). */
export function reviewSystemPrompt(reviewContext: string, english: string): string {
  return fill("skills/scorecard-review/SKILL.md", "System prompt", { review_context: reviewContext, english });
}

/** The bank drill's opening line (each drill's own is in its skill file). */
export const SCAMMER_OPENING_LINE = fill("skills/bank-fraud-call/SKILL.md", "Opening line", { scammer_name: SCAMMER_NAME });

/**
 * Sam's first words when a drill ends; none after a hang-up, as the caller has
 * gone. A returning caller is welcomed back, by `name` if one is remembered.
 */
export function handoverLine(outcome: DrillOutcome, returning = false, name?: string): string {
  if (!has("identity/sam.md", `Handover: ${outcome}`)) return "";
  const greeting = fill("identity/sam.md", returning ? "Greeting for a returning caller" : "Greeting", { coach_name: COACH_NAME, name: name ?? "" });
  return fill("identity/sam.md", `Handover: ${outcome}`, { greeting });
}

/** The cue for Sam to carry straight on from the handover into the debrief. */
export function handoverNext(returning = false): string {
  return fill("identity/sam.md", returning ? "Next for a returning caller" : "Next");
}

/** Sam's handover lines for a first-time caller. */
export const COACH_HANDOVER_LINES: Record<DrillOutcome, string> = Object.fromEntries(
  DRILL_OUTCOMES.map((o) => [o, handoverLine(o)]),
) as Record<DrillOutcome, string>;

export const WELCOME_GREETING = fill("identity/scam-gym.md", "Welcome greeting");

/** Julie's short acknowledgements if her reply is slow to start. */
export const SCAMMER_FILLERS: string[] = listFillers();
function listFillers(): string[] {
  return fill("identity/julie.md", "Fillers")
    .split("\n")
    .map((l) => /^\s*-\s+(.*)$/.exec(l)?.[1]?.trim())
    .filter((l): l is string => !!l);
}

/** Said instead of a reply when the model fails, so the line never goes quiet. */
export const FALLBACK_LINE = fill("identity/voice.md", "Line trouble");
