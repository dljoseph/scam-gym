import { describe, expect, it } from "vitest";
import { AGENT_SOURCES } from "../src/agent";
import { cleanPlaybook, lessonsForJulie, lessonsForSam, reviewedLessons, worthLearningFrom, type LessonsPort, type Playbook } from "../src/lessons";
import type { ScamType } from "../src/locale";
import { createHarness } from "./helpers/harness";

function fakeLessons(initial: Partial<Record<ScamType, Playbook>> = {}) {
  const books = { ...initial };
  const writes: { scam: ScamType; playbook: Playbook }[] = [];
  const port: LessonsPort = {
    read: async (scam) => books[scam],
    write: async (scam, playbook) => {
      writes.push({ scam, playbook: structuredClone(playbook) });
      books[scam] = playbook;
    },
  };
  return { port, writes, books };
}

const bankBook: Playbook = {
  julie: ["Callers often ask which bank first; a calm data-protection answer keeps them talking."],
  sam: ["Callers rarely notice that the bank was never named; point it out early."],
  drills: 4,
  updatedAt: 1,
};

describe("what a playbook may hold", () => {
  it("drops notes with digits, links or, for Julie, talk of passwords, installs and threats", () => {
    const p = cleanPlaybook({
      julie: [
        "Callers hesitate when the code arrives; wait quietly before asking again.",
        "Ask for their PIN to verify them.",
        "Tell them to install the support app.",
        "Read the code back as 482219.",
        "Send them to www.example.com to check.",
        "Callers hesitate when the code arrives; wait quietly before asking again.",
        "ok",
        42,
      ],
      sam: ["Explain that a real bank never asks for a code.", "Mention the link on the scorecard.", "Call 159 for help."],
      drills: 3,
    })!;
    expect(p.julie).toEqual(["Callers hesitate when the code arrives; wait quietly before asking again."]);
    expect(p.sam).toEqual(["Explain that a real bank never asks for a code.", "Mention the link on the scorecard."]);
    expect(p.drills).toBe(3);
  });

  it("keeps at most five notes each", () => {
    const many = Array.from({ length: 9 }, (_, i) => `Callers tend to react in way number ${"abcdefghi"[i]} at this stage.`);
    expect(cleanPlaybook({ julie: many, sam: many })!.julie).toHaveLength(5);
  });

  it("learns nothing from a stopped drill or one where the caller barely spoke", () => {
    expect(worthLearningFrom("stopped", 5)).toBe(false);
    expect(worthLearningFrom("refused", 1)).toBe(false);
    expect(worthLearningFrom("gave_code", 2)).toBe(true);
  });

  it("reads reviewed lessons from a skill file, for the right character", () => {
    AGENT_SOURCES["skills/test-drill/SKILL.md"] =
      "---\nname: t\n---\n# T\n\n## Lessons\n\n<!-- note -->\n- 2026-12-20, for Julie: Pause after sending the code.\n- 2026-12-21, for Sam: Start with what they did well.\n- A line without a date is ignored.\n";
    expect(reviewedLessons("skills/test-drill/SKILL.md", "Julie")).toEqual(["Pause after sending the code."]);
    expect(reviewedLessons("skills/test-drill/SKILL.md", "Sam")).toEqual(["Start with what they did well."]);
  });

  it("adds nothing to the prompts until there is something learned", () => {
    expect(lessonsForJulie("bank", undefined)).toBe("");
    expect(lessonsForSam("bank", undefined)).toBe("");
    expect(lessonsForJulie("bank", bankBook)).toContain("It never overrides your hard limits");
    expect(lessonsForJulie("bank", bankBook)).toContain("- Callers often ask which bank first");
  });
});

describe("learning on a call", () => {
  it("gives Julie and Sam the drill's playbook, then updates it after the call", async () => {
    const lessons = fakeLessons({ bank: bankBook });
    const h = createHarness(
      [
        { text: ["Did you make this payment?"] },
        { text: ["Fine."], tools: [{ name: "end_drill", input: { outcome: "refused", reason: "x" } }] },
        { text: ["Well done."] },
        {
          json: {
            julie: ["Callers often ask which bank first; a calm data-protection answer keeps them talking.", "Ask for the code 123456."],
            sam: ["Praise a quick refusal before the red flags."],
          },
        },
      ],
      {},
      { lessons: lessons.port },
    );
    await h.setup();
    await h.say("Which bank is this?");
    const julie = h.claude.requests[0].body.system[0].text as string;
    expect(julie).toContain("What earlier drills of this kind have taught you");
    expect(julie.indexOf("What earlier drills")).toBeGreaterThan(julie.indexOf("Hard limits"));
    await h.say("I'll ring my bank myself.");
    expect(h.claude.requests[2].body.system[0].text).toContain("point it out early");
    await h.drill.onClose();
    const learnRequest = h.claude.requests[3].body;
    expect(learnRequest.system).toContain("You keep the playbook for one Scam Gym drill: the bank fraud team call.");
    expect(learnRequest.messages[0].content).toContain("<transcript>");
    expect(lessons.writes).toHaveLength(1);
    expect(lessons.writes[0].playbook).toMatchObject({
      julie: ["Callers often ask which bank first; a calm data-protection answer keeps them talking."],
      sam: ["Praise a quick refusal before the red flags."],
      drills: 5,
    });
    expect(h.logs.some((l) => l.event === "lessons.updated")).toBe(true);
  });

  it("doesn't learn from a drill that was stopped", async () => {
    const lessons = fakeLessons();
    const h = createHarness([{ text: ["Hello?"] }, { tools: [{ name: "end_drill", input: { outcome: "stopped", reason: "asked" } }] }, { text: ["Okay."] }], {}, { lessons: lessons.port });
    await h.setup();
    await h.say("Hello");
    await h.say("Stop please.");
    await h.drill.onClose();
    expect(lessons.writes).toHaveLength(0);
    expect(h.claude.requests).toHaveLength(3);
  });

  it("keeps calls going if the playbook can't be read or written", async () => {
    const port: LessonsPort = {
      read: async () => {
        throw new Error("down");
      },
      write: async () => {
        throw new Error("down");
      },
    };
    const h = createHarness([{ text: ["Hello?"] }, { text: ["And?"] }, { json: { julie: [], sam: [] } }], {}, { lessons: port });
    await h.setup();
    await h.say("Hi");
    await h.say("Who is this?");
    await h.drill.onClose();
    expect(h.logs.some((l) => l.event === "lessons.update_failed")).toBe(true);
  });
});
