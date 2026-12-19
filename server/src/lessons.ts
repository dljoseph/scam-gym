// How the skills get better over time (agent/skills/learn-from-a-drill).
//
// Each drill has a short playbook: at most five notes for Julie and five for
// Sam, about callers in general, never one caller. After a drill, one Claude
// request rewrites it from the redacted transcript and the scorecard review;
// on the next call of that drill, Julie and Sam get it, together with any
// lessons a person has reviewed and written into the drill's skill file.
//
// Learning is bounded twice: the instructions say what a note may cover, and
// cleanLessons() drops anything with digits, links or (for Julie) talk of
// passwords, card details, installs and the like, whatever the model wrote.

import type Anthropic from "@anthropic-ai/sdk";
import { DRILL_SKILLS, doc, fill } from "./agent";
import { listSection } from "./agent-files";
import type { ScamType } from "./locale";
import type { DrillOutcome } from "./prompts";
import { outcomeSummary } from "./prompts";
import { redact } from "./text";

export interface Playbook {
  julie: string[];
  sam: string[];
  /** Drills it has learned from. */
  drills: number;
  updatedAt: number;
}

export interface LessonsPort {
  read(scam: ScamType): Promise<Playbook | undefined>;
  write(scam: ScamType, playbook: Playbook): Promise<void>;
}

export const MAX_NOTES = 5;
const LEARN = "skills/learn-from-a-drill/SKILL.md";

const ANYWHERE = /\d|https?:|www\.|@|\.(?:com|co\.uk|org|net)\b/i;
const NOT_FOR_JULIE =
  /password|\bpins?\b|card (?:number|details)|account (?:number|details)|sort code|date of birth|\baddress|install|download|\bapps?\b|\blinks?\b|website|click|gift card|threat|violen|hurt|police|arrest/i;

function cleanList(raw: unknown, forJulie: boolean): string[] {
  const seen = new Set<string>();
  return (Array.isArray(raw) ? raw : [])
    .filter((x): x is string => typeof x === "string")
    .filter((x) => !ANYWHERE.test(x) && !(forJulie && NOT_FOR_JULIE.test(x)))
    .map((x) => redact(x).replace(/\s+/g, " ").trim().slice(0, 200))
    .filter((x) => x.length >= 8)
    .filter((x) => {
      const key = x.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, MAX_NOTES);
}

/** Trust nothing about a stored or generated playbook. */
export function cleanPlaybook(raw: unknown): Playbook | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const o = raw as Record<string, unknown>;
  const julie = cleanList(o.julie, true);
  const sam = cleanList(o.sam, false);
  const drills = typeof o.drills === "number" && o.drills > 0 ? Math.floor(o.drills) : 0;
  const updatedAt = typeof o.updatedAt === "number" && o.updatedAt > 0 ? o.updatedAt : 0;
  return { julie, sam, drills, updatedAt };
}

/** Reviewed lessons from a skill file's "Lessons" section, for one character. */
export function reviewedLessons(path: string, who: "Julie" | "Sam"): string[] {
  const d = doc(path);
  if (!d.sections.has("lessons")) return [];
  const re = new RegExp(`^\\d{4}-\\d{2}-\\d{2},\\s*for ${who}:\\s*(.+)$`, "i");
  return listSection(d, "Lessons", `agent/${path}`)
    .map((line) => re.exec(line)?.[1]?.trim())
    .filter((x): x is string => !!x);
}

function bullets(notes: string[]): string {
  return notes.map((n) => `- ${n}`).join("\n");
}

/** Julie's learned notes for this drill (reviewed first, then recent), or "" if there are none. */
export function lessonsForJulie(scam: ScamType, playbook: Playbook | undefined): string {
  const notes = [...reviewedLessons(DRILL_SKILLS[scam], "Julie"), ...(playbook?.julie ?? [])];
  return notes.length ? fill(LEARN, "For Julie", { notes: bullets(notes) }) : "";
}

/** Sam's learned notes for this drill and for debriefs in general, or "" if there are none. */
export function lessonsForSam(scam: ScamType, playbook: Playbook | undefined): string {
  const notes = [
    ...reviewedLessons("skills/debrief/SKILL.md", "Sam"),
    ...reviewedLessons(DRILL_SKILLS[scam], "Sam"),
    ...(playbook?.sam ?? []),
  ];
  return notes.length ? fill(LEARN, "For Sam", { notes: bullets(notes) }) : "";
}

const SCHEMA = {
  type: "object",
  properties: {
    julie: { type: "array", items: { type: "string" }, description: "The updated notes for Julie, at most five." },
    sam: { type: "array", items: { type: "string" }, description: "The updated notes for Sam, at most five." },
  },
  required: ["julie", "sam"],
  additionalProperties: false,
};

const DRILL_NAMES: Record<ScamType, string> = {
  bank: "the bank fraud team call",
  parcel: "the parcel delivery fee call",
  tech: "the fake tech support call",
};

/** Whether a finished drill has anything to teach. */
export function worthLearningFrom(outcome: DrillOutcome | undefined, callerTurns: number): boolean {
  return !!outcome && outcome !== "stopped" && callerTurns >= 2;
}

/** One Claude request that rewrites the drill's playbook from one more drill. */
export async function learnFromDrill(
  llm: Anthropic,
  model: string,
  input: {
    scam: ScamType;
    current: Playbook | undefined;
    outcome: DrillOutcome;
    transcript: string;
    moments: { kind: string; title: string }[];
    now: number;
  },
  timeoutMs = 20_000,
): Promise<Playbook> {
  const none = "(none yet)";
  const system = fill(LEARN, "System prompt", {
    drill: DRILL_NAMES[input.scam],
    julie_notes: input.current?.julie.length ? bullets(input.current.julie) : none,
    sam_notes: input.current?.sam.length ? bullets(input.current.sam) : none,
  });
  const marked = input.moments.map((m) => `- ${m.kind === "good_move" ? "Good move" : "Red flag"}: ${redact(m.title)}`).join("\n") || "(none)";
  const message = await llm.messages.create(
    {
      model,
      max_tokens: 800,
      ...(model.startsWith("claude-haiku") ? { thinking: { type: "disabled" as const } } : {}),
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
      system,
      messages: [
        {
          role: "user",
          content: `How it ended: ${outcomeSummary(input.outcome)}\n\nWhat the review marked:\n${marked}\n\n<transcript>\n${input.transcript}\n</transcript>`,
        },
      ],
    },
    { timeout: timeoutMs, maxRetries: 0 },
  );
  if (message.stop_reason === "refusal") throw new Error("learning declined");
  const text = message.content.find((b) => b.type === "text");
  if (!text || text.type !== "text") throw new Error("learning returned no text");
  const cleaned = cleanPlaybook(JSON.parse(text.text))!;
  return { julie: cleaned.julie, sam: cleaned.sam, drills: (input.current?.drills ?? 0) + 1, updatedAt: input.now };
}
