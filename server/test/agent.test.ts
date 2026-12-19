// The agent's Markdown files (agent/ at the root of the repository) are what
// Julie and Sam are told. These checks make sure every file the server needs
// is bundled, every section it looks up exists, every placeholder is filled,
// and the safety rules are still in place after an edit.

import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { AGENT_SOURCES, DRILL_SKILLS, toolsFor } from "../src/agent";
import { parseDoc, render } from "../src/agent-files";
import { LOCALES, type Scenario } from "../src/locale";
import {
  COACH_HANDOVER_LINES,
  COACH_NAME,
  coachSystemPrompt,
  DRILL_OUTCOMES,
  FALLBACK_LINE,
  reviewSystemPrompt,
  SCAMMER_FILLERS,
  SCAMMER_NAME,
  scammerSystemPrompt,
  WELCOME_GREETING,
} from "../src/prompts";
import { scamScript } from "../src/scams";

const AGENT_DIR = join(__dirname, "..", "..", "agent");

function markdownFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? markdownFiles(path) : name.endsWith(".md") ? [relative(AGENT_DIR, path)] : [];
  });
}

// Real banks, couriers, providers and tech firms that nothing Julie says may name.
const REAL_NAMES =
  /Royal Mail|Parcelforce|Evri|Hermes|DPD|Yodel|USPS|UPS\b|FedEx|DHL|\bBT\b|\bSky\b|Virgin|TalkTalk|Comcast|Xfinity|Verizon|AT&T|Spectrum|Microsoft|Windows|Apple Support|AnyDesk|TeamViewer|Barclays|HSBC|Lloyds|NatWest|Santander|Monzo|Halifax|Nationwide|Chase|Wells Fargo|Bank of America|Citibank/;

const WHENS = [
  undefined,
  { today: "Monday 2 March" },
  { today: "Saturday 19 December", season: { name: "the run-up to Christmas", detail: "It's the busiest week for parcels.", example: "with Christmas coming, we've seen a lot of this" } },
];

function everyScenario(): Array<[keyof typeof LOCALES, Scenario]> {
  const out: Array<[keyof typeof LOCALES, Scenario]> = [];
  for (const [region, l] of Object.entries(LOCALES) as Array<[keyof typeof LOCALES, (typeof LOCALES)["GB"]]>) {
    for (const when of WHENS) {
      for (const charge of l.charges) out.push([region, { type: "bank", testMerchant: l.testMerchants[0], charge, when }]);
      for (const fee of l.parcelFees) out.push([region, { type: "parcel", shop: l.parcelShops[0], fee, when }]);
      for (const problem of l.techProblems) out.push([region, { type: "tech", problem, when }]);
    }
  }
  return out;
}

describe("the agent folder", () => {
  it("bundles every identity, skill and tool file, so a new file can't be forgotten", () => {
    const onDisk = markdownFiles(AGENT_DIR).filter((p) => !p.endsWith("README.md")).sort();
    expect(Object.keys(AGENT_SOURCES).sort()).toEqual(onDisk);
  });

  it("gives every skill and identity file a name in its front matter", () => {
    for (const [path, src] of Object.entries(AGENT_SOURCES)) {
      expect(parseDoc(src).meta.name, path).toBeTruthy();
    }
  });

  it("takes the characters' names from their identity files", () => {
    expect(SCAMMER_NAME).toBe("Julie");
    expect(COACH_NAME).toBe("Sam");
  });

  it("builds every prompt for every drill, story, country and time of year with nothing left unfilled", () => {
    for (const [region, sc] of everyScenario()) {
      const l = LOCALES[region];
      const s = scamScript(l, sc);
      const texts = [
        scammerSystemPrompt(l, sc),
        ...DRILL_OUTCOMES.map((o) => coachSystemPrompt(l, sc, o, "[1.0] caller: hello")),
        reviewSystemPrompt(s.analysis, l.english),
        s.opening,
        s.codeText("123456"),
        ...s.fallbackFlags,
        s.hints,
      ];
      for (const t of texts) {
        expect(t).not.toMatch(/\{\{|\}\}/);
        expect(t).not.toMatch(REAL_NAMES);
      }
      expect(s.codeText("123456")).toMatch(/^Scam Gym practice drill: .*123456/);
    }
  });

  it("keeps Julie's hard limits and the stop rule in every drill", () => {
    for (const [region, sc] of everyScenario()) {
      const p = scammerSystemPrompt(LOCALES[region], sc);
      expect(p).toContain("The ONLY secret you ever ask for is the drill code from the text message.");
      expect(p).toContain('step out of character at once and use end_drill with outcome "stopped"');
      expect(p).toContain("never threats of violence");
    }
  });

  it("mentions the season only at busy times of year", () => {
    const l = LOCALES.GB;
    const quiet = scammerSystemPrompt(l, { type: "parcel", shop: "Amazon", fee: l.parcelFees[0], when: WHENS[1] });
    expect(quiet).toContain("- Today is Monday 2 March.\n- Straight after");
    expect(quiet).not.toContain("Real fraud callers mention the time of year");
    const busy = scammerSystemPrompt(l, { type: "parcel", shop: "Amazon", fee: l.parcelFees[0], when: WHENS[2] });
    expect(busy).toContain('for example "with the run-up to Christmas, we\'ve got a lot of parcels out"');
    expect(busy).toContain("never claim to be from the government or a tax office.");
    const none = scammerSystemPrompt(l, { type: "tech", problem: l.techProblems[0] });
    expect(none).toContain("The scenario:\n- You claim to be from");
    expect(none).not.toContain("Today is");
  });

  it("loads the tools each character may use, in order, with their schemas", () => {
    expect(toolsFor("identity/julie.md").map((t) => t.name)).toEqual(["send_security_code", "end_drill"]);
    expect(toolsFor("identity/sam.md").map((t) => t.name)).toEqual(["send_scorecard", "end_call", "forget_me", "remember_name"]);
    const endDrill = toolsFor("identity/julie.md")[1];
    expect(endDrill.input_schema).toMatchObject({ required: ["outcome", "reason"], properties: { outcome: { enum: ["refused", "stopped"] } } });
  });

  it("has Sam's handover lines, Julie's fillers, the welcome and the fallback line", () => {
    expect(COACH_HANDOVER_LINES.hung_up).toBe("");
    for (const o of ["gave_code", "refused", "stopped", "timed_out"] as const) expect(COACH_HANDOVER_LINES[o]).toContain("Hi, I'm Sam");
    expect(SCAMMER_FILLERS).toEqual(["Okay.", "Right.", "I see.", "Mm-hm."]);
    expect(WELCOME_GREETING).toMatch(/^Welcome to Scam Gym\. This is a practice call/);
    expect(FALLBACK_LINE).toBe("Sorry, the line's a bit crackly. Could you say that again?");
  });

  it("has a skill file for every drill", () => {
    expect(Object.keys(DRILL_SKILLS).sort()).toEqual(["bank", "parcel", "tech"]);
  });
});

describe("the template rules", () => {
  it("fills values, dotted values and blocks, and never reads a value as a template", () => {
    expect(render("Hi {{a.b}}{{#c}}, c is on{{/c}}{{^d}}, no d{{/d}}", { a: { b: "{{x}}" }, c: "yes" })).toBe("Hi {{x}}, c is on, no d");
    expect(render("{{#a}}A{{^b}} no b{{/b}}{{#b}} b{{/b}}{{/a}}", { a: "y", b: "" })).toBe("A no b");
    expect(render("{{#a}}A{{^b}} no b{{/b}}{{/a}}", { b: "" })).toBe("");
  });

  it("fails loudly on a missing value", () => {
    expect(() => render("{{nope}}", {})).toThrow(/nope/);
  });

  it("reads sections, ignores reader notes and the text before the first section", () => {
    const d = parseDoc("---\nname: X\n---\n# Title\nIntro {{ignored}}\n\n## One\n\n<!-- note -->\nLine 1\n\nLine 2\n\n## Two\nB\n");
    expect(d.meta).toEqual({ name: "X" });
    expect(d.sections.get("one")).toBe("Line 1\n\nLine 2");
    expect(d.sections.get("two")).toBe("B");
  });
});
