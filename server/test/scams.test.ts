import { describe, expect, it } from "vitest";
import { LOCALES, pickScenario, SCAM_TYPES } from "../src/locale";
import { scamScript } from "../src/scams";
import { renderScorecardPage, type ScorecardRecord } from "../src/scorecard";
import { conversationRelayTwiml } from "../src/twilio";
import { createHarness } from "./helpers/harness";

// Real couriers, providers, tech firms and remote-access apps that no drill may name.
const REAL_NAMES =
  /Royal Mail|Parcelforce|Evri|Hermes|DPD|Yodel|USPS|UPS\b|FedEx|DHL|BT\b|Sky\b|Virgin|TalkTalk|Comcast|Xfinity|Verizon|AT&T|Spectrum|Microsoft|Windows|Apple Support|AnyDesk|TeamViewer|Barclays|HSBC|Lloyds|NatWest|Chase|Wells Fargo/;

const words = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const sayDigits = (code: string) => code.split("").map((d) => words[Number(d)]).join(" ");

describe("parcel delivery fee drill", () => {
  it("opens as the delivery team, tells the fee story and never names a courier", async () => {
    const h = createHarness([{ text: ["Is that you?"] }], {}, { random: () => 0 });
    await h.setup("inbound", "parcel");
    expect(h.sent[1].token).toContain("from the delivery team about a parcel");
    await h.say("Yes, speaking.");
    const system = h.claude.requests[0].body.system[0].text as string;
    expect(h.stored?.scenario).toMatchObject({ type: "parcel", shop: "Amazon", fee: LOCALES.GB.parcelFees[0] });
    expect(system).toContain("parcel from Amazon couldn't be delivered: there's an unpaid redelivery fee of one pound forty-five");
    expect(system).toContain("Never name a courier, delivery company or postal service");
    expect(system).toContain("Never ask them to click a link");
    expect(system).not.toMatch(REAL_NAMES);
    expect(system).not.toContain("fraud prevention team at your bank");
    expect(h.logs.find((l) => l.event === "drill.started")?.data).toMatchObject({ scam: "parcel", shop: "Amazon" });
  });

  it("texts a payment approval code and scores a read-out as the scammer's win", async () => {
    const h = createHarness(
      [
        { text: ["I'm sending the payment approval code to your mobile now."], tools: [{ name: "send_security_code" }] },
        { text: ["Let me know when it arrives."] },
        { text: ["Let's pause the drill there."] },
      ],
      {},
      { scorecards: true },
    );
    await h.setup("inbound", "parcel");
    await h.say("Oh, I am expecting something.");
    expect(h.sms[0].body).toMatch(/^Scam Gym practice drill: your payment approval code is \d{6}\./);
    expect(h.sms[0].body).toContain("even if they say they're a delivery company");
    await h.say(`It's ${sayDigits(h.stored!.code!)}.`);
    expect(h.stored?.outcome).toBe("gave_code");
    const coach = h.claude.requests.at(-1)!.body.system[0].text as string;
    expect(coach).toContain("pretend delivery caller");
    expect(coach).toContain("delivery companies don't phone you to take fees");
  });

  it("puts the parcel story and rule on the scorecard page", async () => {
    const h = createHarness([{ text: ["Stay on the line."] }, { json: { headline: "h", tip: "t", moments: [] } }], {}, { scorecards: true, random: () => 0 });
    await h.setup("inbound", "parcel");
    await h.say("No thanks.");
    await h.drill.onClose();
    const card = h.scorecards[0];
    expect(card.story).toMatchObject({ scam: "parcel", shop: "Amazon", fee: "£1.45", feeName: "redelivery fee" });
    expect(card.rule).toContain("Delivery firms don't ring to take fees");
    const page = renderScorecardPage(card);
    expect(page).toContain("\"the delivery team\"");
    expect(page).toContain("£1.45 redelivery fee");
    expect(page).toContain("Delivery firms don&#39;t ring to take fees");
    expect(page).not.toContain("back of your card");
    const analysis = h.claude.requests.at(-1)!.body.system as string;
    expect(analysis).toContain("the delivery team");
  });
});

describe("fake tech support drill", () => {
  it("opens as tech support at an unnamed provider, localised for US callers", async () => {
    const h = createHarness([{ text: ["Thanks for confirming."] }]);
    await h.setup("outbound-api", "tech");
    expect(h.sent[1].token).toContain("technical support team at your internet provider");
    await h.say("Yes.");
    const system = h.claude.requests[0].body.system[0].text as string;
    expect(system).toContain("internet service will be cut off within the hour");
    expect(system).toContain("Never ask them to download, install, open or type anything");
    expect(system).toContain("American English");
    expect(system).not.toMatch(REAL_NAMES);
  });

  it("keeps UK tech drills British: broadband, not internet service", async () => {
    const h = createHarness([{ text: ["Right."] }]);
    await h.setup("inbound", "tech");
    expect(h.sent[1].token).toContain("your broadband provider");
    await h.say("Yes.");
    const system = h.claude.requests[0].body.system[0].text as string;
    expect(system).toContain("broadband will be cut off");
    expect(system).toContain("British English");
  });

  it("texts a remote access code, and the coach teaches the tech support rule", async () => {
    const h = createHarness([
      { text: ["I'm texting you a one-time access code now."], tools: [{ name: "send_security_code" }] },
      { text: ["Let me know when it arrives."] },
      { text: ["Fine, it's your funeral."], tools: [{ name: "end_drill", input: { outcome: "refused", reason: "x" } }] },
      { text: ["Well done."] },
    ]);
    await h.setup("inbound", "tech");
    await h.say("What do you need?");
    expect(h.sms[0].body).toMatch(/your remote access code is \d{6}\./);
    await h.say("No, I'll ring my provider myself.");
    expect(h.stored?.outcome).toBe("refused");
    const coach = h.claude.requests.at(-1)!.body.system[0].text as string;
    expect(coach).toContain("pretend tech support caller");
    expect(coach).toContain("never give a caller an access code");
    expect(coach).not.toMatch(REAL_NAMES);
  });
});

describe("choosing the drill", () => {
  it("picks one at random when the call doesn't say which", async () => {
    for (const [random, type] of [[0, "bank"], [0.5, "parcel"], [0.99, "tech"]] as const) {
      const h = createHarness([], {}, { random: () => random });
      await h.setup("inbound", null);
      expect(h.stored?.scenario?.type).toBe(type);
    }
  });

  it("ignores an unknown drill name", async () => {
    const h = createHarness([], {}, { random: () => 0.99 });
    await h.setup("inbound", "lottery");
    expect(h.stored?.scenario?.type).toBe("tech");
  });

  it("passes the drill to the WebSocket as a ConversationRelay parameter", () => {
    const twiml = conversationRelayTwiml({
      relayUrl: "wss://example.test/relay",
      welcomeGreeting: "Hi",
      language: "en-GB",
      voice: "v",
      ttsProvider: "ElevenLabs",
      transcriptionProvider: "Deepgram",
      speechModel: "nova-3-general",
      turnDetection: false,
      hints: "a,b",
      parameters: { scam: "parcel" },
    });
    expect(twiml).toContain('<Parameter name="scam" value="parcel" /></ConversationRelay>');
  });

  it("gives every drill in both countries an opening line, a code text and a rule, naming no real company", () => {
    for (const region of ["GB", "US"] as const) {
      for (const type of SCAM_TYPES) {
        for (let i = 0; i < 6; i++) {
          const script = scamScript(LOCALES[region], pickScenario(LOCALES[region], () => i / 6, type));
          expect(script.type).toBe(type);
          expect(script.opening).toMatch(/^Hello, this is Sophie/);
          expect(script.codeText("123456")).toContain("123456");
          expect(script.codeText("123456")).toMatch(/^Scam Gym practice drill/);
          for (const text of [script.opening, script.story, script.coachStory, script.rule, script.ruleWritten, script.checkWritten]) {
            expect(text).not.toMatch(REAL_NAMES);
          }
        }
      }
    }
  });
});

describe("older scorecards", () => {
  it("renders a record from before there were several drills as a bank drill", () => {
    const record: ScorecardRecord = {
      v: 1,
      createdAt: Date.UTC(2026, 11, 19),
      expiresAt: Date.UTC(2027, 0, 18),
      region: "GB",
      outcome: "refused",
      headline: "Well done",
      tip: "Hang up.",
      safeHelp: "Call 159.",
      seconds: 90,
      story: { testCharge: "£1.00", testMerchant: "Apple", amount: "£649.99", merchant: "Amazon", item: "a new iPhone" },
      moments: [],
      transcript: [],
    };
    const page = renderScorecardPage(record);
    expect(page).toContain("fraud prevention team at your bank");
    expect(page).toContain("A real bank will never ask you to read out a code");
  });
});
