import { describe, expect, it } from "vitest";
import type { Env } from "../src/env";
import { accessCodes, checkAccessCode, isTesterCode, normaliseCode } from "../src/gate";
import { readWatchToken, watchToken } from "../src/twilio";
import { mergeWatch, stageForCallStatus } from "../src/watch";
import { createHarness } from "./helpers/harness";

const env = (codes?: string) => ({ ACCESS_CODES: codes }) as unknown as Env;
const CALL_SID = "CA" + "0".repeat(32);

describe("access codes", () => {
  it("ignores case, spaces and dashes", () => {
    expect(normaliseCode(" sg-7k4m q2xp ")).toBe("SG7K4MQ2XP");
  });

  it("refuses codes too short to be safe", () => {
    expect(accessCodes(env("abc, SG-7K4M-Q2XP"))).toEqual(["SG7K4MQ2XP"]);
  });

  it("opens only for a listed code", async () => {
    const e = env("SG-7K4M-Q2XP,JUDGE-2027-ABCD");
    expect(await checkAccessCode(e, "sg7k4m-q2xp")).toBe("ok");
    expect(await checkAccessCode(e, "judge 2027 abcd")).toBe("ok");
    expect(await checkAccessCode(e, "SG-7K4M-Q2XQ")).toBe("wrong");
    expect(await checkAccessCode(e, undefined)).toBe("wrong");
    expect(await checkAccessCode(e, 12345678)).toBe("wrong");
  });

  it("lets tester codes in too, and tells them apart from judges' codes", async () => {
    const e = { ACCESS_CODES: "SG-7K4M-Q2XP", TESTER_CODES: "TEST-DARREN-99, short" } as unknown as Env;
    expect(await checkAccessCode(e, "test darren 99")).toBe("ok");
    expect(await isTesterCode(e, "TEST-DARREN-99")).toBe(true);
    expect(await isTesterCode(e, "SG-7K4M-Q2XP")).toBe(false);
    expect(await isTesterCode(e, "short")).toBe(false);
    expect(await isTesterCode(env("SG-7K4M-Q2XP"), "SG-7K4M-Q2XP")).toBe(false);
  });

  it("is shut when no codes are set", async () => {
    expect(await checkAccessCode(env(undefined), "SG-7K4M-Q2XP")).toBe("closed");
    expect(await checkAccessCode(env(""), "SG-7K4M-Q2XP")).toBe("closed");
  });
});

describe("watch tokens", () => {
  it("round-trips and rejects tampering", async () => {
    const token = await watchToken("secret", CALL_SID);
    expect(await readWatchToken("secret", token)).toBe(CALL_SID);
    expect(await readWatchToken("other-secret", token)).toBeUndefined();
    const otherSid = "CA" + "1".repeat(32);
    expect(await readWatchToken("secret", token.replace(CALL_SID, otherSid))).toBeUndefined();
    expect(await readWatchToken("secret", "nonsense")).toBeUndefined();
  });
});

describe("watch status", () => {
  it("only moves forward", () => {
    let s = mergeWatch(undefined, { stage: "calling", scam: "parcel" }, 1);
    s = mergeWatch(s, { stage: "scam" }, 2);
    s = mergeWatch(s, { stage: "answered" }, 3); // a late status callback
    expect(s).toMatchObject({ stage: "scam", scam: "parcel", updatedAt: 3 });
    s = mergeWatch(s, { stage: "code", codeText: "Your code is 123456", codeTextSent: false }, 4);
    s = mergeWatch(s, { scorecardUrl: "https://x.test/s/abc" }, 5);
    expect(s).toMatchObject({ stage: "code", codeText: "Your code is 123456", scorecardUrl: "https://x.test/s/abc" });
  });

  it("marks a call that never connected as missed, but not one that did", () => {
    const ringing = mergeWatch(undefined, { stage: "ringing" }, 1);
    expect(mergeWatch(ringing, stageForCallStatus("no-answer")!, 2)).toMatchObject({ stage: "missed", missed: "no-answer" });
    const answered = mergeWatch(ringing, stageForCallStatus("in-progress")!, 2);
    expect(mergeWatch(answered, { stage: "missed" }, 3).stage).toBe("answered");
    expect(mergeWatch(answered, stageForCallStatus("completed")!, 3).stage).toBe("ended");
    expect(stageForCallStatus("queued")).toBeUndefined();
  });
});

describe("drill progress for the web page", () => {
  it("reports each stage of an outbound drill, with the code text and the scorecard link", async () => {
    const h = createHarness(
      [
        { text: ["I'm sending you a code now."], tools: [{ name: "send_security_code" }] },
        { text: ["Could you read it back to me?"] },
        { text: ["The first red flag was the urgency."] },
        { json: { headline: "you read the code out", tip: "Never read a code out.", moments: [] } },
      ],
      {},
      { scorecards: true },
    );
    await h.setup("outbound-api", "parcel");
    await h.say("Oh, a parcel?");
    const code = h.stored!.code!;
    await h.say(`It's ${code}.`);
    await h.drill.onClose();

    const updates = h.reports.map((r) => r.update);
    expect(h.reports.every((r) => r.callSid === CALL_SID)).toBe(true);
    expect(updates[0]).toEqual({ stage: "scam", scam: "parcel" });
    expect(updates[1]).toEqual({ stage: "code", codeText: h.sms[0].body, codeTextSent: true });
    expect(updates[1].codeText).toContain(code);
    expect(updates[2]).toEqual({ stage: "coach", outcome: "gave_code" });
    expect(updates).toContainEqual({ scorecardUrl: `https://scam-gym.test/s/${"A".repeat(22)}` });
    expect(updates.at(-1)).toEqual({ stage: "ended", outcome: "gave_code" });
    // Never the caller's number or their words.
    expect(JSON.stringify(updates)).not.toContain("+1555");
    expect(JSON.stringify(updates)).not.toContain("parcel?");
  });

  it("says when the code text didn't go through", async () => {
    const h = createHarness([{ text: ["Sending a code."], tools: [{ name: "send_security_code" }] }, { text: ["Got it?"] }], {}, { smsFails: true });
    await h.setup("outbound-api");
    await h.say("Okay.");
    expect(h.reports.find((r) => r.update.stage === "code")?.update.codeTextSent).toBe(false);
  });

  it("reports nothing for inbound calls, which no page is watching", async () => {
    const h = createHarness([{ text: ["Please hold."] }]);
    await h.setup("inbound");
    await h.say("Hello?");
    await h.drill.onClose();
    expect(h.reports).toEqual([]);
  });
});
