// The agent's Markdown files, bundled into the Worker at build time (see the
// "rules" in wrangler.jsonc). The folder at the root of the repository is the
// source of truth: edit the files there, not strings here.

import scamGymMd from "../../agent/identity/scam-gym.md";
import julieMd from "../../agent/identity/julie.md";
import samMd from "../../agent/identity/sam.md";
import voiceMd from "../../agent/identity/voice.md";
import callersMd from "../../agent/identity/callers.md";
import bankMd from "../../agent/skills/bank-fraud-call/SKILL.md";
import parcelMd from "../../agent/skills/parcel-fee-call/SKILL.md";
import techMd from "../../agent/skills/tech-support-call/SKILL.md";
import debriefMd from "../../agent/skills/debrief/SKILL.md";
import reviewMd from "../../agent/skills/scorecard-review/SKILL.md";
import learnMd from "../../agent/skills/learn-from-a-drill/SKILL.md";
import sendCodeMd from "../../agent/tools/send_security_code.md";
import endDrillMd from "../../agent/tools/end_drill.md";
import sendScorecardMd from "../../agent/tools/send_scorecard.md";
import endCallMd from "../../agent/tools/end_call.md";
import forgetMeMd from "../../agent/tools/forget_me.md";
import rememberNameMd from "../../agent/tools/remember_name.md";
import callerNotesMd from "../../agent/memory/caller-notes.md";

import { type AgentDoc, jsonSection, listSection, parseDoc, render, section, type Vars } from "./agent-files";
import type { ScamType } from "./locale";

/** Every bundled file by its path inside agent/. */
export const AGENT_SOURCES: Record<string, string> = {
  "identity/scam-gym.md": scamGymMd,
  "identity/julie.md": julieMd,
  "identity/sam.md": samMd,
  "identity/voice.md": voiceMd,
  "identity/callers.md": callersMd,
  "skills/bank-fraud-call/SKILL.md": bankMd,
  "skills/parcel-fee-call/SKILL.md": parcelMd,
  "skills/tech-support-call/SKILL.md": techMd,
  "skills/debrief/SKILL.md": debriefMd,
  "skills/scorecard-review/SKILL.md": reviewMd,
  "skills/learn-from-a-drill/SKILL.md": learnMd,
  "tools/send_security_code.md": sendCodeMd,
  "tools/end_drill.md": endDrillMd,
  "tools/send_scorecard.md": sendScorecardMd,
  "tools/end_call.md": endCallMd,
  "tools/forget_me.md": forgetMeMd,
  "tools/remember_name.md": rememberNameMd,
  "memory/caller-notes.md": callerNotesMd,
};

const docs = new Map<string, AgentDoc>();
export function doc(path: string): AgentDoc {
  let d = docs.get(path);
  if (!d) {
    const src = AGENT_SOURCES[path];
    if (src === undefined) throw new Error(`agent/${path} is not bundled`);
    d = parseDoc(src, `agent/${path}`);
    docs.set(path, d);
  }
  return d;
}

/** A section of an agent file, with its placeholders filled in. */
export function fill(path: string, heading: string, vars: Vars = {}): string {
  return render(section(doc(path), heading, `agent/${path}`), vars, `agent/${path}`);
}

export function list(path: string, heading: string, vars: Vars = {}): string[] {
  return listSection(doc(path), heading, `agent/${path}`).map((item) => render(item, vars, `agent/${path}`));
}

export function has(path: string, heading: string): boolean {
  return doc(path).sections.has(heading.toLowerCase());
}

export function meta(path: string, key: string): string {
  const v = doc(path).meta[key];
  if (v === undefined) throw new Error(`agent/${path}: no "${key}" in its front matter`);
  return v;
}

/** Each drill's skill file. */
export const DRILL_SKILLS: Record<ScamType, string> = {
  bank: "skills/bank-fraud-call/SKILL.md",
  parcel: "skills/parcel-fee-call/SKILL.md",
  tech: "skills/tech-support-call/SKILL.md",
};

export interface ToolDef {
  name: string;
  description: string;
  input_schema: { type: "object"; [key: string]: unknown };
}

/** The tools a character may use, from the `tools:` line of its identity file, in that order. */
export function toolsFor(identityPath: string): ToolDef[] {
  return meta(identityPath, "tools")
    .split(",")
    .map((n) => n.trim())
    .filter(Boolean)
    .map((name) => {
      const path = `tools/${name}.md`;
      const schema = jsonSection(doc(path), "Input schema", `agent/${path}`) as ToolDef["input_schema"];
      return { name: meta(path, "name"), description: fill(path, "Description"), input_schema: schema };
    });
}
