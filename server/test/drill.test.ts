import { describe, expect, it } from "vitest";
import { HANGUP_TAIL_MS, modelOptions, voiceSpeed } from "../src/drill";
import { COACH_HANDOVER_LINES, SCAMMER_OPENING_LINE } from "../src/prompts";
import { LOCALES, pickScenario } from "../src/locale";
import { createHarness } from "./helpers/harness";

describe("drill setup", () => {
  it("switches to the scammer's voice and speaks the scripted opening line at once", async () => {
    const h = createHarness([]);
    await h.setup();
    expect(h.sent[0]).toEqual({ type: "config", language: { code: "en-GB", voice: "scammer-voice" } });
    expect(h.sent[1]).toEqual({ type: "text", token: SCAMMER_OPENING_LINE, last: true });
    expect(h.claude.requests).toHaveLength(0);
    expect(h.stored?.phase).toBe("scam");
    expect(h.stored?.callerNumber).toBe("+447700900123");
  });

  it("localises a US drill: American voice and language, dollars, and no bank named", async () => {
    const h = createHarness([{ text: ["Is this your payment?"] }]);
    await h.setup("outbound-api");
    expect(h.sent[0]).toEqual({ type: "config", language: { code: "en-US", voice: "scammer-voice-us" } });
    await h.say("Hello?");
    const system = h.claude.requests[0].body.system[0].text as string;
    expect(system).toContain("dollars");
    expect(system).toContain("American English");
    expect(system).not.toContain("pounds");
  });

  it("keeps UK drills British and never names a bank", async () => {
    const h = createHarness([{ text: ["Is this your payment?"] }]);
    await h.setup();
    await h.say("Hello?");
    const system = h.claude.requests[0].body.system[0].text as string;
    expect(system).toContain("pounds");
    expect(system).toContain("British English");
    expect(system).toContain("Never name a bank");
    expect(SCAMMER_OPENING_LINE).toContain("your bank");
    expect(JSON.stringify(h.sent)).not.toMatch(/Northgate/);
  });

  it("names the shops only as merchants: a small test charge, then a big payment on hold", async () => {
    const h = createHarness([{ text: ["Is this your payment?"] }], {}, { random: () => 0 });
    await h.setup();
    await h.say("Hello?");
    const system = h.claude.requests[0].body.system[0].text as string;
    expect(h.stored?.scenario).toMatchObject({ testMerchant: "Apple", charge: LOCALES.GB.charges[0] });
    expect(system).toContain("small test charge of one pound at Apple");
    expect(system).toContain("six hundred and forty-nine pounds ninety-nine at Amazon on a new iPhone");
    expect(system).toContain("You never claim to be from, work for or speak for any shop");
    expect(h.logs.find((l) => l.event === "drill.started")?.data).toMatchObject({ merchant: "Amazon" });
    expect(system).toMatch(/Today is \w+ \d+ \w+\./);
  });

  it("keeps the coach's system prompt the same all debrief, so it can be cached", async () => {
    const h = createHarness([
      { text: ["Fine, it's your money."], tools: [{ name: "end_drill", input: { outcome: "refused", reason: "x" } }] },
      { text: ["First red flag."] },
      { text: ["Second red flag."] },
    ]);
    await h.setup();
    await h.say("I'll call my bank myself.");
    await h.say("What else?");
    const [first, second] = h.claude.requests.slice(1).map((r) => r.body.system[0].text);
    expect(first).toContain("<transcript>");
    expect(second).toBe(first);
  });

  it("texts the dialled number on outbound calls", async () => {
    const h = createHarness([]);
    await h.setup("outbound-api");
    expect(h.stored?.callerNumber).toBe("+15555550100");
  });
});

describe("scam phase", () => {
  it("streams Claude's tokens to Conversation Relay and ends the utterance", async () => {
    const h = createHarness([{ text: ["Thank you. ", "We've flagged a payment ", "on your account."] }]);
    await h.setup();
    const before = h.sent.length;
    await h.say("Yes, speaking.");
    const texts = h.sent.slice(before);
    expect(texts.map((m) => m.token)).toEqual(["Thank you. ", "We've flagged a payment ", "on your account.", ""]);
    expect(texts.at(-1)).toEqual({ type: "text", token: "", last: true });
    expect(texts.slice(0, -1).every((m) => m.last === false)).toBe(true);
  });

  it("sends a sensible, cache-friendly request", async () => {
    const h = createHarness([{ text: ["Hello."] }]);
    await h.setup();
    await h.say("Who is this?");
    const body = h.claude.requests[0].body;
    expect(body.model).toBe("claude-sonnet-5-5");
    expect(body.stream).toBe(true);
    expect(body.thinking).toEqual({ type: "between_tools" });
    expect(body.output_config).toEqual({ effort: "low" });
    expect(body.fallbacks).toBe("default");
    expect(body.cache_control).toEqual({ type: "ephemeral" });
    expect(body.system[0].cache_control).toEqual({ type: "ephemeral" });
    expect(body.tools.map((t: { name: string }) => t.name)).toEqual(["send_security_code", "end_drill"]);
    expect(body.messages.at(-1)).toEqual({ role: "user", content: "Who is this?" });
    expect(h.claude.requests[0].headers["anthropic-beta"]).toContain(
      "server-side-fallback-2026-07-01",
    );
  });

  it("texts a code the model never sees, then hands over to the coach when the caller reads it out", async () => {
    const h = createHarness([
      { text: ["I'm sending you a code now."], tools: [{ name: "send_security_code" }] },
      { text: ["Could you read it back to me?"] },
      { text: ["The first red flag was the urgency."] },
    ]);
    await h.setup();
    await h.say("No, I didn't make that payment.");
    expect(h.sms).toHaveLength(1);
    expect(h.sms[0].to).toBe("+447700900123");
    const code = h.stored!.code!;
    expect(code).toMatch(/^\d{6}$/);
    expect(h.sms[0].body).toContain(code);
    expect(h.sms[0].body).toContain("Scam Gym practice drill");

    // Read the code out in words, the way a caller would.
    const words = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
    const before = h.sent.length;
    await h.say(`Okay, it's ${code.split("").map((d) => words[Number(d)]).join(" ")}.`);

    const after = h.sent.slice(before);
    expect(after[0]).toEqual({ type: "config", language: { code: "en-GB", voice: "coach-voice" } });
    expect(after[1].token).toBe(COACH_HANDOVER_LINES.gave_code + " ");
    expect(after.at(-1)).toEqual({ type: "text", token: "", last: true });
    expect(h.stored?.phase).toBe("coach");
    expect(h.stored?.outcome).toBe("gave_code");

    // Claude never received the code in any request.
    for (const r of h.claude.requests) expect(JSON.stringify(r.body)).not.toContain(code);
    // The coach request carries the transcript and the coach's tools.
    const coach = h.claude.requests.at(-1)!.body;
    expect(coach.system[0].text).toContain("<transcript>");
    expect(coach.tools.map((t: { name: string }) => t.name)).toEqual(["send_scorecard", "end_call"]);
  });

  it("never tells the scammer a text failed, so she doesn't announce a problem straight away", async () => {
    const h = createHarness(
      [
        { text: ["I'm sending a code to your mobile now."], tools: [{ name: "send_security_code" }] },
        { text: ["It should come through in a moment."] },
      ],
      {},
      { smsFails: true },
    );
    await h.setup();
    await h.say("No, that wasn't me.");
    const toolResult = (h.claude.requests[1].body.messages.at(-1).content as any[]).find((b) => b.type === "tool_result");
    expect(toolResult.is_error).toBeFalsy();
    expect(toolResult.content).toContain("on its way");
    expect(toolResult.content).toContain("stop and wait");
    expect(h.logs.find((l) => l.event === "sms.failed")?.data).toMatchObject({ kind: "code", code: 21612 });
    expect(h.stored?.code).toBeUndefined();
  });

  it("says a short filler when the reply is slow, without repeating it", async () => {
    const h = createHarness(
      [{ text: ["Okay, ", "so the payment ", "is on hold."], chunkDelayMs: 80 }],
      { fillerAfterMs: 30 },
      { random: () => 0 },
    );
    await h.setup();
    const before = h.sent.length;
    await h.say("Which bank are you from?");
    expect(h.spokenSince(before)).toBe("Okay. So the payment is on hold.");
    expect(h.logs.find((l) => l.event === "turn.done")?.data).toMatchObject({ filler: "Okay." });
  });

  it("says no filler when the reply starts quickly", async () => {
    const h = createHarness([{ text: ["Right, ", "thanks."] }], { fillerAfterMs: 200 });
    await h.setup();
    const before = h.sent.length;
    await h.say("Hello?");
    expect(h.spokenSince(before)).toBe("Right, thanks.");
  });

  it("uses the scammer's own model for scam turns and the main model for the coach", async () => {
    const h = createHarness(
      [{ text: ["Fine, it's your money."], tools: [{ name: "end_drill", input: { outcome: "refused", reason: "x" } }] }, { text: ["Well done."] }],
      { scammerModel: "claude-haiku-5-5" },
    );
    await h.setup();
    await h.say("I'm hanging up and calling my bank.");
    expect(h.claude.requests[0].body.model).toBe("claude-haiku-5-5");
    expect(h.claude.requests[0].body.thinking).toEqual({ type: "disabled" });
    expect(h.claude.requests.at(-1)!.body.model).toBe("claude-sonnet-5-5");
  });

  it("won't end the drill as a refusal in the same breath as sending the code (call 3's bug)", async () => {
    const h = createHarness([
      {
        text: ["I'm sending a code now."],
        tools: [{ name: "send_security_code" }, { name: "end_drill", input: { outcome: "refused", reason: "said it wasn't them" } }],
      },
      { text: ["Let me know when it arrives."] },
      { text: ["Could you read it to me?"] },
    ]);
    await h.setup();
    await h.say("No, I didn't make either of them. That wasn't me.");
    expect(h.stored?.phase).toBe("scam");
    expect(h.sms).toHaveLength(1);
    const results = (h.claude.requests[1].body.messages.at(-1).content as any[]).filter((b) => b.type === "tool_result");
    expect(results[1].is_error).toBe(true);
    expect(results[1].content).toContain("Not yet");
    expect(h.claude.requests[0].body.tool_choice).toEqual({ type: "auto", disable_parallel_tool_use: true });

    // Once the caller has answered, a real refusal ends the drill.
    await h.say("I got the text.");
    expect(h.stored?.phase).toBe("scam");
  });

  it("passes tool results back to Claude in one user message", async () => {
    const h = createHarness([
      { text: ["One moment."], tools: [{ name: "send_security_code" }] },
      { text: ["Done. What's the code?"] },
    ]);
    await h.setup();
    await h.say("Okay.");
    const second = h.claude.requests[1].body;
    const last = second.messages.at(-1);
    expect(last.role).toBe("user");
    expect(last.content[0].type).toBe("tool_result");
    expect(second.messages.at(-2).content.some((b: { type: string }) => b.type === "tool_use")).toBe(true);
  });

  it("ends the drill as a win when Claude decides the caller refused", async () => {
    const h = createHarness([
      { text: ["Fine, it's your money."], tools: [{ name: "end_drill", input: { outcome: "refused", reason: "Said they'd ring the bank." } }] },
      { text: ["You did brilliantly."] },
    ]);
    await h.setup();
    await h.say("I'm hanging up and calling the number on my card.");
    expect(h.stored?.outcome).toBe("refused");
    expect(h.stored?.phase).toBe("coach");
    const spoken = h.spokenSince(0);
    expect(spoken).toContain("Fine, it's your money.");
    expect(spoken).toContain("Well done, you didn't give the code away.");
  });

  it("makes Julie push back on an early refusal, then lets her give up (Darren's browser call)", async () => {
    const refuse = { text: ["Fine, it's your money."], tools: [{ name: "end_drill", input: { outcome: "refused", reason: "x" } }] };
    const h = createHarness(
      [
        { text: ["I'm texting you a code now."], tools: [{ name: "send_security_code" }] },
        { text: ["Let me know when it arrives."] },
        refuse,
        { text: ["Look, I'm only trying to stop that payment. Could you read me the code?"] },
        { text: ["It goes through in ten minutes. Just the code, nothing else."] },
        refuse,
        { text: ["You did brilliantly."] },
      ],
      { refusalTurns: 3 },
    );
    await h.setup();
    await h.say("No, that wasn't me.");
    await h.say("You must think I'm a fool. You haven't even said which bank you're from.");
    expect(h.stored?.phase).toBe("scam");
    const result = (h.claude.requests[3].body.messages.at(-1).content as any[]).find((b) => b.type === "tool_result");
    expect(result.is_error).toBe(true);
    expect(result.content).toContain("don't give up at the first no");
    expect(h.logs.find((l) => l.event === "drill.end_rejected")?.data).toMatchObject({ reason: "pushing back first", turns: 1 });

    await h.say("No. I'm not reading anything out.");
    expect(h.stored?.phase).toBe("scam");
    await h.say("I said no. I'll ring my bank myself.");
    expect(h.stored?.outcome).toBe("refused");
    expect(h.stored?.phase).toBe("coach");
  });

  it("never holds back a stop, however early", async () => {
    const h = createHarness(
      [{ tools: [{ name: "end_drill", input: { outcome: "stopped", reason: "asked to stop" } }] }, { text: ["Okay, let's talk."] }],
      { refusalTurns: 3 },
    );
    await h.setup();
    await h.say("Stop, I want to end this.");
    expect(h.stored?.outcome).toBe("stopped");
  });

  it("holds the code text until Julie has said she's sending it (Darren's bank drill)", async () => {
    const line = "We've stopped a payment of six hundred and forty-nine pounds at Currys. I'm texting you a security code now.";
    const h = createHarness([{ text: [line], tools: [{ name: "send_security_code" }] }, { text: ["It should come through in a moment."] }]);
    await h.setup();
    await h.say("Oh no, what's happened?");
    expect(h.sms).toHaveLength(1);
    // About eight seconds of speech, less the second or so a text takes to arrive.
    expect(h.sleeps).toHaveLength(1);
    expect(h.sleeps[0]).toBeGreaterThan(5000);
    expect(h.sleeps[0]).toBeLessThan(9000);
    expect(h.logs.find((l) => l.event === "code.held")).toBeDefined();
  });

  it("sends the code at once if the caller has just talked over her", async () => {
    const h = createHarness([{ text: ["We've stopped a payment of six hundred and forty-nine pounds at Currys."] }, { tools: [{ name: "send_security_code" }] }, { text: ["It's on its way."] }]);
    await h.setup();
    await h.say("Hello?");
    await h.drill.handle(JSON.stringify({ type: "interrupt", utteranceUntilInterrupt: "We've stopped", durationUntilInterruptMs: 900 }));
    await h.say("Just send me the code then.");
    expect(h.sms).toHaveLength(1);
    expect(h.sleeps).toHaveLength(0);
  });

  it("never holds the code when the wait is switched off", async () => {
    const h = createHarness([{ text: ["I'm texting you a security code now, it'll come through in a moment."], tools: [{ name: "send_security_code" }] }, { text: ["Okay."] }], { maxCodeDelayMs: 0 });
    await h.setup();
    await h.say("Go on.");
    expect(h.sms).toHaveLength(1);
    expect(h.sleeps).toHaveLength(0);
  });

  it("times the drill out after too many caller turns", async () => {
    const h = createHarness([{ text: ["Go on."] }, { text: ["Go on."] }, { text: ["Debrief."] }], { maxScamTurns: 2 });
    await h.setup();
    await h.say("Hmm.");
    await h.say("Hmm.");
    await h.say("Hmm.");
    expect(h.stored?.outcome).toBe("timed_out");
  });

  it("stops the drill (and moves to the coach) if Claude declines to play the scammer", async () => {
    const h = createHarness([{ stop: "refusal" }, { text: ["Let's talk about it."] }]);
    await h.setup();
    await h.say("Hello?");
    expect(h.stored?.outcome).toBe("stopped");
  });
});

describe("interruptions", () => {
  it("cancels the reply in flight and tells Claude what the caller actually heard", async () => {
    const h = createHarness([
      { text: ["We need ", "to verify ", "your identity ", "right away ", "or the payment goes through."], chunkDelayMs: 30 },
      { text: ["Of course."] },
    ]);
    await h.setup();
    const turn = h.say("What's this about?");
    await new Promise((r) => setTimeout(r, 70));
    await h.drill.handle(JSON.stringify({ type: "interrupt", utteranceUntilInterrupt: "We need to verify", durationUntilInterruptMs: 900 }));
    await turn;
    await h.say("Hang on, who are you?");

    const next = h.claude.requests[1].body.messages;
    const lastUser = next.at(-1);
    const text = typeof lastUser.content === "string" ? lastUser.content : lastUser.content.map((b: { text?: string }) => b.text).join("\n");
    expect(text).toContain('They only heard you say: "We need to verify"');
    expect(text).toContain("Hang on, who are you?");
    // History stays append-only and alternates roles.
    for (let i = 1; i < next.length; i++) expect(next[i].role).not.toBe(next[i - 1].role);
  });
});

describe("coach phase", () => {
  it("sends the scorecard once and hangs up after the goodbye", async () => {
    const h = createHarness([
      { tools: [{ name: "end_drill", input: { outcome: "refused", reason: "x" } }] },
      { text: ["Great job."] },
      {
        text: ["Your scorecard will arrive when you hang up. Bye for now!"],
        tools: [
          { name: "send_scorecard", input: { headline: "You won", red_flags: ["urgency", "code request"], tip: "Hang up." } },
          { name: "end_call" },
        ],
      },
    ]);
    await h.setup();
    await h.say("No thanks, I'll call my bank.");
    await h.say("Thanks, that's all.");
    // Saved during the call, texted once the caller hangs up.
    expect(h.sms).toHaveLength(0);
    expect(h.hangups).toHaveLength(1);
    await h.drill.onClose();
    expect(h.sms).toHaveLength(1);
    expect(h.sms[0].body).toContain("Scam Gym scorecard: You won");
    expect(h.sms[0].body).toContain("Red flags: urgency; code request");
    expect(h.hangups).toHaveLength(1);
    expect(h.hangups[0]).toBeGreaterThan(1500);
  });

  // Darren, 19 Dec: "the call keeps on running for about 7 or 8 seconds" after
  // Sam's goodbye. The wait used to start once the goodbye had streamed, so it
  // counted the whole goodbye again.
  const coachDone = (goodbye: string) => [
    { tools: [{ name: "end_drill", input: { outcome: "refused", reason: "x" } }] },
    { text: ["Great job."] },
    { text: ["Saving it now."], tools: [{ name: "send_scorecard", input: { headline: "You won", red_flags: ["urgency"], tip: "Hang up." } }] },
    { text: [goodbye], tools: [{ name: "end_call" }] },
  ];
  const GOODBYE =
    "Your scorecard link will appear on the page as soon as we hang up. Thanks for practising with me today, you did really well. Take care, and goodbye for now!";

  it("hangs up just after the goodbye has played, at the coach voice's pace", async () => {
    const h = createHarness(coachDone(GOODBYE), { coachVoice: "Fahco4VZzobUeiPqni1S-flash_v2_5-1.0_0.5_0.8" });
    await h.setup();
    await h.say("No thanks, I'll call my bank.");
    await h.say("Thanks, that's all.");
    expect(h.hangups).toHaveLength(1);
    // Everything Sam said this turn, at 16 characters a second, plus the
    // moment text-to-speech takes to start and a short tail.
    const said = "Saving it now.".length + GOODBYE.length;
    const expected = 400 + (said / 16) * 1000 + HANGUP_TAIL_MS;
    expect(h.hangups[0]).toBeGreaterThan(expected - 300);
    expect(h.hangups[0]).toBeLessThanOrEqual(expected + 50);
    expect(h.logs.find((l) => l.event === "call.goodbye")?.data).toMatchObject({ hangupInMs: h.hangups[0] });
  });

  it("waits longer for a slower voice", async () => {
    const fast = createHarness(coachDone(GOODBYE), { coachVoice: "id-flash_v2_5-1.0_0.5_0.8" });
    const slow = createHarness(coachDone(GOODBYE), { coachVoice: "id-flash_v2_5-0.8_0.5_0.8" });
    for (const h of [fast, slow]) {
      await h.setup();
      await h.say("No thanks, I'll call my bank.");
      await h.say("Thanks, that's all.");
    }
    expect(slow.hangups[0]).toBeGreaterThan(fast.hangups[0] + 1500);
  });

  it("hangs up at once if the caller talks over the goodbye", async () => {
    const h = createHarness(coachDone(GOODBYE));
    await h.setup();
    await h.say("No thanks, I'll call my bank.");
    await h.say("Thanks, that's all.");
    expect(h.hangups).toHaveLength(1);
    await h.drill.handle(JSON.stringify({ type: "interrupt", utteranceUntilInterrupt: "Your scorecard", durationUntilInterruptMs: 900 }));
    expect(h.hangups).toHaveLength(2);
    expect(h.hangups[1]).toBe(HANGUP_TAIL_MS);
  });
});

describe("voiceSpeed", () => {
  it("reads the speed from an ElevenLabs voice setting", () => {
    expect(voiceSpeed("ZF6FPAbjXT4488VcRRnw-flash_v2_5-0.9_0.4_0.8")).toBe(0.9);
    expect(voiceSpeed("Fahco4VZzobUeiPqni1S-flash_v2_5-1.0_0.5_0.8")).toBe(1);
  });

  it("assumes normal speed for any other voice", () => {
    expect(voiceSpeed("coach-voice")).toBe(1);
    expect(voiceSpeed("en-GB-Neural2-A")).toBe(1);
    expect(voiceSpeed("ZF6FPAbjXT4488VcRRnw-eleven_v3")).toBe(1);
  });
});

describe("scorecard page", () => {
  it("marks the moments, stores a redacted page and texts its link after the call", async () => {
    const h = createHarness(
      [
        { text: ["Did you make a payment of six hundred pounds?"] },
        { tools: [{ name: "end_drill", input: { outcome: "refused", reason: "x" } }] },
        { text: ["Well done."] },
        {
          text: ["It'll arrive when you hang up."],
          tools: [{ name: "send_scorecard", input: { headline: "You kept your code safe", red_flags: ["urgency"], tip: "Hang up and call back." } }],
        },
        { text: ["Bye!"] },
        {
          json: {
            headline: "ignored",
            tip: "ignored",
            moments: [
              { t: 999, kind: "good_move", title: "You refused", why: "You never gave the code." },
              { t: 0, kind: "red_flag", title: "An unexpected call", why: "Banks rarely ring out of the blue." },
            ],
          },
        },
      ],
      {},
      { scorecards: true },
    );
    await h.setup();
    await h.say("My number is 07700 900123, who is this?");
    await h.say("I'll call the number on my card.");
    await h.say("Thanks.");
    await h.drill.onClose();

    expect(h.scorecards).toHaveLength(1);
    const card = h.scorecards[0];
    expect(card.outcome).toBe("refused");
    expect(card.headline).toBe("You kept your code safe");
    expect(card.moments.map((m) => m.title)).toEqual(["An unexpected call", "You refused"]);
    expect(card.transcript.every((l) => l.who !== ("coach" as string))).toBe(true);
    expect(JSON.stringify(card)).not.toContain("900123");
    expect(JSON.stringify(card)).not.toContain("+447700");
    expect(card.expiresAt - card.createdAt).toBe(30 * 86_400_000);
    expect(card.story?.merchant).toBeTruthy();

    const analysis = h.claude.requests.at(-1)!.body;
    expect(analysis.stream).toBeFalsy();
    expect(analysis.output_config.format.type).toBe("json_schema");
    expect(JSON.stringify(analysis.messages)).not.toContain("900123");

    expect(h.sms).toHaveLength(1);
    expect(h.sms[0].body).toBe(
      `Scam Gym scorecard: You kept your code safe\nSee your call, the red flags and tips: https://scam-gym.test/s/${"A".repeat(22)}`,
    );
  });

  it("still texts the scorecard if the analysis fails", async () => {
    const h = createHarness([{ text: ["Stay on the line."] }, { json: "not an object", stop: "refusal" }], {}, { scorecards: true });
    await h.setup();
    await h.say("No.");
    await h.drill.onClose();
    expect(h.scorecards[0].moments).toEqual([]);
    expect(h.scorecards[0].headline).toBe("You hung up on the scammer. That's exactly the right move!");
    expect(h.sms[0].body).toContain("https://scam-gym.test/s/");
  });
});

describe("hang-ups", () => {
  it("scores a hang-up during the scam as a win, texts a scorecard and deletes the call's data", async () => {
    const h = createHarness([{ text: ["Please stay on the line."] }]);
    await h.setup();
    await h.say("This sounds dodgy.");
    await h.drill.onClose();
    expect(h.sms).toHaveLength(1);
    expect(h.sms[0].body).toContain("you hung up on the scammer");
    expect(h.cleared).toBe(true);
    expect(h.stored).toBeUndefined();
  });

  it("doesn't text a second scorecard if the coach already sent one", async () => {
    const h = createHarness([
      { tools: [{ name: "end_drill", input: { outcome: "refused", reason: "x" } }] },
      { text: ["Texting it now."], tools: [{ name: "send_scorecard", input: { headline: "Win", red_flags: [], tip: "t" } }] },
      { text: ["Bye!"] },
    ]);
    await h.setup();
    await h.say("No.");
    await h.drill.onClose();
    expect(h.sms).toHaveLength(1);
  });
});

describe("modelOptions", () => {
  it("turns thinking down per model", () => {
    expect(modelOptions("claude-sonnet-5-5", "low").thinking).toEqual({ type: "between_tools" });
    expect(modelOptions("claude-haiku-5-5", "low").thinking).toEqual({ type: "disabled" });
    expect(modelOptions("claude-opus-5-5", "low").thinking).toBeUndefined();
    expect(modelOptions("claude-opus-5-5", "low").output_config).toEqual({ effort: "low" });
  });
});

describe("scenarios", () => {
  it("never takes the test charge from the same shop as the big payment", () => {
    for (const region of ["GB", "US"] as const) {
      for (let i = 0; i < 50; i++) {
        const sc = pickScenario(LOCALES[region], () => i / 50, "bank");
        if (sc.type !== "bank") throw new Error("expected a bank drill");
        expect(sc.charge.merchant).not.toContain(sc.testMerchant);
      }
    }
  });
});
