import twilio from "twilio";
import { describe, expect, it } from "vitest";
import { readOutCode, redact, spokenDigits } from "../src/text";
import {
  smsSender,
  conversationRelayTwiml,
  isValidRelayToken,
  isValidTwilioRequest,
  relayToken,
  twilioSignature,
} from "../src/twilio";

describe("spokenDigits", () => {
  it.each([
    ["it's 482913", "482913"],
    ["four eight two nine one three", "482913"],
    ["four eight two, nine one three", "482913"],
    ["double four eight two", "4482"],
    ["oh seven seven double one", "07711"],
    ["4 8 2 9 1 3", "482913"],
    ["I want to go for a walk", ""],
    ["one two three four", "1234"],
    ["it was for nine two", "492"],
  ])("%s -> %s", (input, expected) => {
    expect(spokenDigits(input)).toBe(expected);
  });
});

describe("readOutCode", () => {
  it("spots the whole code or a run of four of its digits", () => {
    expect(readOutCode("482913", "482913")).toBe(true);
    expect(readOutCode("8291", "482913")).toBe(true);
    expect(readOutCode("482", "482913")).toBe(false);
    expect(readOutCode("", "482913")).toBe(false);
  });
});

describe("redact", () => {
  it("removes digit runs from log lines", () => {
    expect(redact("my code is 482 913 ok")).toBe("my code is [digits] ok");
    expect(redact("call 07700 900123")).toBe("call [digits]");
    expect(redact("I have 2 cats")).toBe("I have 2 cats");
  });
});

describe("Twilio webhook signatures", () => {
  const token = "test_auth_token_123";
  const url = "https://scam-gym.example.workers.dev/twiml";
  const params = { CallSid: "CA" + "a".repeat(32), From: "+447700900123", To: "+15555550100", Direction: "inbound" };

  it("match the official Twilio library", async () => {
    const ours = await twilioSignature(token, url, params);
    expect(twilio.validateRequest(token, ours, url, params)).toBe(true);
  });

  it("reject a tampered request", async () => {
    const sig = await twilioSignature(token, url, params);
    expect(await isValidTwilioRequest(token, url, params, sig)).toBe(true);
    expect(await isValidTwilioRequest(token, url, { ...params, From: "+15550000000" }, sig)).toBe(false);
    expect(await isValidTwilioRequest(token, url, params, null)).toBe(false);
  });
});

describe("relay tokens", () => {
  const callSid = "CA" + "b".repeat(32);
  it("are bound to the call and expire", async () => {
    const now = 1_800_000_000;
    const sig = await relayToken("secret", callSid, now);
    expect(await isValidRelayToken("secret", callSid, now, sig, now + 5)).toBe(true);
    expect(await isValidRelayToken("secret", "CA" + "c".repeat(32), now, sig, now + 5)).toBe(false);
    expect(await isValidRelayToken("other", callSid, now, sig, now + 5)).toBe(false);
    expect(await isValidRelayToken("secret", callSid, now, sig, now + 31 * 60)).toBe(false);
  });
});

describe("TwiML", () => {
  it("escapes attribute values and enables the conversation settings", () => {
    const xml = conversationRelayTwiml({
      relayUrl: "wss://x/relay?call=CA1&ts=1&sig=a",
      welcomeGreeting: 'Welcome "friend" & co',
      language: "en-GB",
      voice: "v",
      ttsProvider: "ElevenLabs",
      transcriptionProvider: "Deepgram",
      speechModel: "nova-3-general",
      turnDetection: true,
      hints: "fraud team",
    });
    expect(xml).toContain('url="wss://x/relay?call=CA1&amp;ts=1&amp;sig=a"');
    expect(xml).toContain('welcomeGreeting="Welcome &quot;friend&quot; &amp; co"');
    expect(xml).toContain('welcomeGreetingInterruptible="none"');
    expect(xml).toContain('ignoreBackchannel="true"');
    expect(xml).toContain('turnDetection="true"');
    expect(xml).not.toContain("eotThreshold");
  });

  it("adds turn detection tuning when set", () => {
    const xml = conversationRelayTwiml({
      relayUrl: "wss://x/relay",
      welcomeGreeting: "Hi",
      language: "en-GB",
      voice: "v",
      ttsProvider: "ElevenLabs",
      transcriptionProvider: "Deepgram",
      speechModel: "nova-3-general",
      turnDetection: true,
      eotThreshold: 0.7,
      speechTimeoutMs: 1200,
      hints: "",
    });
    expect(xml).toContain('eotThreshold="0.7"');
    expect(xml).toContain('speechTimeout="1200"');
  });
});

describe("SMS sender", () => {
  const env = { TWILIO_PHONE_NUMBER: "+17792047816", TWILIO_MESSAGING_SERVICE_SID: "MG123" } as any;
  it("texts UK numbers from the alphanumeric sender and US numbers from the +1 number", () => {
    expect(smsSender(env, "+447700900123")).toEqual({ MessagingServiceSid: "MG123" });
    expect(smsSender(env, "+15555550100")).toEqual({ From: "+17792047816" });
    expect(smsSender({ ...env, TWILIO_MESSAGING_SERVICE_SID: "" }, "+447700900123")).toEqual({ From: "+17792047816" });
  });
});
