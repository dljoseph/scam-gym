import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import twilio from "twilio";
import {
  browserCallerKey,
  browserRegion,
  browserWatchId,
  isBrowserCallerKey,
  isBrowserId,
  newBrowserId,
  newBrowserIdentity,
  parseBrowserCaller,
} from "../src/browser";
import { readWatchToken, voiceAccessToken, watchToken } from "../src/twilio";
import { coachSystemPrompt } from "../src/prompts";
import { LOCALES, pickScenario } from "../src/locale";
import { createHarness } from "./helpers/harness";

/** A JWT's header and payload, and whether its HS256 signature matches the secret. */
function readJwt(token: string, secret: string) {
  const [h, p, sig] = token.split(".");
  const part = (x: string) => JSON.parse(Buffer.from(x, "base64url").toString("utf8"));
  const valid = createHmac("sha256", secret).update(`${h}.${p}`).digest("base64url") === sig;
  return { header: part(h), payload: part(p), valid };
}

const BROWSER = "0123456789abcdef0123456789abcdef";
const BROWSER_CALL = { browser: BROWSER, region: "US", watch: "web_00112233aabbccdd" };

describe("browser identities", () => {
  it("makes a one-off identity per drill that names the browser and a fresh nonce", () => {
    const a = newBrowserIdentity(BROWSER);
    const b = newBrowserIdentity(BROWSER);
    expect(a.identity).toMatch(/^web_[0-9a-f]{32}_[0-9a-f]{16}$/);
    expect(a.nonce).not.toBe(b.nonce);
    expect(parseBrowserCaller(`client:${a.identity}`)).toEqual({ browserId: BROWSER, nonce: a.nonce, tester: false });
  });

  it("marks a tester's drill in the identity", () => {
    const t = newBrowserIdentity(BROWSER, true);
    expect(t.identity).toMatch(/^webt_[0-9a-f]{32}_[0-9a-f]{16}$/);
    expect(parseBrowserCaller(`client:${t.identity}`)).toEqual({ browserId: BROWSER, nonce: t.nonce, tester: true });
    expect(parseBrowserCaller(`client:webx_${BROWSER}_00112233aabbccdd`)).toBeUndefined();
  });

  it("only accepts identities it could have made", () => {
    expect(parseBrowserCaller("+447700900123")).toBeUndefined();
    expect(parseBrowserCaller("client:alice")).toBeUndefined();
    expect(parseBrowserCaller(`web_${BROWSER}_00112233aabbccdd`)).toBeUndefined(); // no client: prefix
    expect(parseBrowserCaller(`client:web_${BROWSER}_0011`)).toBeUndefined();
    expect(() => newBrowserIdentity("not-an-id")).toThrow();
    expect(isBrowserId(newBrowserId())).toBe(true);
    expect(isBrowserId("ABC")).toBe(false);
  });

  it("keys browser callers apart from phone numbers, and defaults to a UK drill", () => {
    expect(browserCallerKey(BROWSER)).toBe(`browser:${BROWSER}`);
    expect(isBrowserCallerKey(browserCallerKey(BROWSER))).toBe(true);
    expect(isBrowserCallerKey("+447700900123")).toBe(false);
    expect(browserRegion("US")).toBe("US");
    expect(browserRegion("FR")).toBe("GB");
    expect(browserRegion(undefined)).toBe("GB");
  });

  it("signs watch tokens for browser drills, which have no CallSid yet", async () => {
    const id = browserWatchId("00112233aabbccdd");
    const token = await watchToken("secret", id);
    expect(await readWatchToken("secret", token)).toBe(id);
    expect(await readWatchToken("other", token)).toBeUndefined();
    expect(await readWatchToken("secret", `web_nope.${token.split(".")[1]}`)).toBeUndefined();
  });
});

describe("voice access token", () => {
  const options = {
    accountSid: "AC" + "1".repeat(32),
    apiKeySid: "SK" + "2".repeat(32),
    apiKeySecret: "key-secret",
    appSid: "AP" + "3".repeat(32),
    identity: `web_${BROWSER}_00112233aabbccdd`,
    ttlSeconds: 300,
  };

  it("is a JWT Twilio accepts: HS256 with the API key, outgoing calls to our TwiML App only", async () => {
    const token = await voiceAccessToken(options);
    const decoded = readJwt(token, "key-secret");
    expect(decoded.valid).toBe(true);
    expect(readJwt(token, "wrong-secret").valid).toBe(false);
    expect(decoded.header).toMatchObject({ alg: "HS256", typ: "JWT", cty: "twilio-fpa;v=1" });
    expect(decoded.payload).toMatchObject({ iss: options.apiKeySid, sub: options.accountSid });
    expect(decoded.payload.exp - decoded.payload.iat).toBe(300);
    expect(decoded.payload.grants).toEqual({
      identity: options.identity,
      voice: { outgoing: { application_sid: options.appSid } },
    });
  });

  it("matches what Twilio's own helper library makes", async () => {
    const theirs = new twilio.jwt.AccessToken(options.accountSid, options.apiKeySid, options.apiKeySecret, {
      identity: options.identity,
      ttl: 300,
    });
    theirs.addGrant(new twilio.jwt.AccessToken.VoiceGrant({ outgoingApplicationSid: options.appSid }));
    const a = readJwt(await voiceAccessToken(options), options.apiKeySecret);
    const b = readJwt(theirs.toJwt(), options.apiKeySecret);
    expect(a.valid && b.valid).toBe(true);
    expect(a.header).toEqual(b.header);
    const strip = ({ iat, exp, jti, ...rest }: Record<string, any>) => rest;
    expect(strip(a.payload)).toEqual(strip(b.payload));
    expect(a.payload.jti).toMatch(new RegExp(`^${options.apiKeySid}-\\d+$`));
  });
});

describe("a drill from the browser", () => {
  it("is set in the country the caller chose, remembered by browser, and reports to the page's watch", async () => {
    const h = createHarness([{ text: ["Is this your payment?"] }]);
    await h.setup("inbound", "bank", BROWSER_CALL, `client:web_${BROWSER}_00112233aabbccdd`);
    expect(h.sent[0]).toEqual({ type: "config", language: { code: "en-US", voice: "scammer-voice-us" } });
    expect(h.stored).toMatchObject({ browser: true, region: "US", callerNumber: `browser:${BROWSER}`, watchId: BROWSER_CALL.watch });
    expect(h.reports.at(-1)).toEqual({ callSid: BROWSER_CALL.watch, update: { stage: "scam", scam: "bank" } });
    expect(h.logs.find((l) => l.event === "drill.started")?.data).toMatchObject({ direction: "browser" });
  });

  it("shows the code on the page instead of texting it, and still spots it being read out", async () => {
    const h = createHarness([
      { text: ["I'm sending you a code now."], tools: [{ name: "send_security_code" }] },
      { text: ["Could you read it back to me?"] },
      { text: ["The first red flag was the urgency."] },
    ]);
    await h.setup("inbound", "bank", BROWSER_CALL);
    await h.say("No, I didn't make that payment.");
    expect(h.sms).toHaveLength(0);
    const code = h.stored!.code!;
    expect(code).toMatch(/^\d{6}$/);
    const shown = h.reports.find((r) => r.update.stage === "code")!;
    expect(shown.callSid).toBe(BROWSER_CALL.watch);
    expect(shown.update.codeText).toContain(code);
    expect(shown.update.codeTextSent).toBe(false);
    await h.say(`It's ${code.split("").join(" ")}.`);
    expect(h.stored?.outcome).toBe("gave_code");
  });

  it("puts the scorecard link on the page, never in a text", async () => {
    const h = createHarness(
      [
        { tools: [{ name: "end_drill", input: { outcome: "refused", reason: "x" } }] },
        { text: ["Well done."] },
        {
          text: ["Your scorecard's on its way."],
          tools: [{ name: "send_scorecard", input: { headline: "You kept your code safe", red_flags: ["urgency"], tip: "Hang up." } }],
        },
        { text: ["Bye!"] },
        { json: { headline: "x", tip: "y", moments: [] } },
      ],
      {},
      { scorecards: true },
    );
    await h.setup("inbound", "bank", BROWSER_CALL);
    await h.say("I'll call my bank myself.");
    await h.say("Thanks.");
    const coach = h.claude.requests.find((r) => r.body.tools?.some((t: { name: string }) => t.name === "send_scorecard"))!;
    expect(coach.body.system[0].text).toContain("will appear on the Scam Gym page");
    expect(coach.body.system[0].text).not.toContain("will arrive by text");
    const toolResult = JSON.stringify(h.claude.requests.at(-1)!.body.messages);
    expect(toolResult).toContain("appear on the Scam Gym page");
    await h.drill.onClose();
    expect(h.scorecards).toHaveLength(1);
    expect(h.sms).toHaveLength(0);
    expect(h.reports.some((r) => r.callSid === BROWSER_CALL.watch && typeof r.update.scorecardUrl === "string")).toBe(true);
  });

  it("tells phone callers their scorecard comes by text, as before", () => {
    const sc = pickScenario(LOCALES.GB, () => 0, "bank");
    expect(coachSystemPrompt(LOCALES.GB, sc, "refused", "")).toContain("will arrive by text as soon as the call ends");
    expect(coachSystemPrompt(LOCALES.GB, sc, "refused", "", { browser: true })).toContain("will appear on the Scam Gym page");
  });
});
