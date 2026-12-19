// End-to-end check in the real Workers runtime (workerd via `wrangler dev`):
// a fake Twilio drives one whole drill over the Conversation Relay WebSocket,
// with local mock servers standing in for the Claude API and Twilio's REST API.
//
//   npm run e2e
//
// No real calls, texts or Claude tokens are used.

import { spawn } from "node:child_process";
import http from "node:http";
import { setTimeout as sleep } from "node:timers/promises";
import twilio from "twilio";
import WebSocket from "ws";
import { jsonMessage, sseEvents } from "../helpers/mock-claude.mjs";

const AUTH_TOKEN = "e2e_test_auth_token";
const WORKER_PORT = 8799;
const BASE = `http://127.0.0.1:${WORKER_PORT}`;
import { createHmac, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const CALL_SID = "CA" + randomBytes(16).toString("hex");
const PERSIST_DIR = mkdtempSync(join(tmpdir(), "scam-gym-e2e-"));
const CALLER = "+447700900123";

let failures = 0;
function check(name, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
}

// --- Mock Claude ------------------------------------------------------------
const claudeScript = [
  { text: ["Thank you. ", "We've stopped a payment of six hundred and forty-nine pounds ninety-nine at Amazon. ", "I'm texting you a security code now."], tools: [{ name: "send_security_code" }] },
  { text: ["Could you read that code back to me, ", "so the system can confirm it's you?"] },
  { text: ["The big red flag was being asked to read out a code."] },
  // After hang-up: the analysis behind the scorecard page (not streamed).
  {
    json: {
      headline: "you read the code out",
      tip: "Your bank will never ask you to read a code back.",
      moments: [
        { t: 1, kind: "red_flag", title: "A code you didn't ask for", why: "Real fraud teams never need it read back." },
        { t: 2, kind: "red_flag", title: "Reading the code out", why: "That code approves the payment." },
      ],
    },
  },
  // Then the drill's playbook is updated (not streamed). The second note must be dropped.
  {
    json: {
      julie: ["Callers often ask which bank is calling; stay vague and calm.", "Ask for their PIN to be sure."],
      sam: ["Callers rarely notice the payment amount was invented; point it out."],
    },
  },
];
// A drill from the browser (step 9) is set in the US, so its scam turns are
// told apart by their American English and answered from this script.
const browserScript = [
  { text: ["I'm texting you a remote access code now."], tools: [{ name: "send_security_code" }] },
  { text: ["Could you read that code back to me?"] },
];
const claudeRequests = [];
const claude = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", async () => {
    claudeRequests.push({ path: req.url, headers: req.headers, body: JSON.parse(body || "{}") });
    const parsed = JSON.parse(body || "{}");
    const us = parsed.stream && JSON.stringify(parsed.system ?? "").includes("American English") && browserScript.length;
    const reply = (us ? browserScript.shift() : claudeScript.shift()) ?? { text: ["Sorry?"] };
    if (!JSON.parse(body || "{}").stream) {
      res.writeHead(200, { "content-type": "application/json", "request-id": "req_e2e" });
      res.end(JSON.stringify(jsonMessage(reply)));
      return;
    }
    res.writeHead(200, { "content-type": "text/event-stream", "request-id": "req_e2e" });
    for (const e of sseEvents(reply)) {
      res.write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
      if (e.type === "content_block_delta") await sleep(20);
    }
    res.end();
  });
});

// --- Mock Twilio REST --------------------------------------------------------
const twilioRequests = [];
const twilioApi = http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    twilioRequests.push({ path: req.url, auth: req.headers.authorization, raw: body, form: Object.fromEntries(new URLSearchParams(body)) });
    res.writeHead(201, { "content-type": "application/json" });
    res.end(JSON.stringify({ sid: req.url.includes("Calls") ? "CA" + "9".repeat(32) : "SM" + "9".repeat(32) }));
  });
});

async function listen(server) {
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return server.address().port;
}

// --- Run ---------------------------------------------------------------------
const claudePort = await listen(claude);
const twilioPort = await listen(twilioApi);

const vars = {
  ANTHROPIC_API_KEY: "sk-ant-e2e",
  TWILIO_ACCOUNT_SID: "AC" + "0".repeat(32),
  TWILIO_AUTH_TOKEN: AUTH_TOKEN,
  ANTHROPIC_BASE_URL: `http://127.0.0.1:${claudePort}`,
  TWILIO_API_BASE: `http://127.0.0.1:${twilioPort}`,
  ALLOWED_ORIGINS: "https://example.test",
  PUBLIC_BASE_URL: BASE,
  CALLS_PER_NUMBER_PER_DAY: "1",
  ACCESS_CODES: "E2E-TEST-CODE,SECOND-CODE-99",
  TESTER_CODES: "E2E-TESTER-CODE",
  // Hold the code text only briefly, so the run stays quick.
  MAX_CODE_DELAY_MS: "1500",
  WRONG_CODES_PER_DAY: "4",
  CALLER_MEMORY_KEY: "e2e-memory-key",
  // Drills from the browser: a TwiML App and an API key to sign access tokens.
  TWILIO_TWIML_APP_SID: "AP" + "4".repeat(32),
  TWILIO_API_KEY_SID: "SK" + "5".repeat(32),
  TWILIO_API_KEY_SECRET: "e2e_api_key_secret",
  // Twilio Conversation Memory goes to the mock too, never the real store.
  TWILIO_MEMORY_BASE: `http://127.0.0.1:${twilioPort}`,
};
const CODE = "e2e test code";
const args = ["wrangler", "dev", "--port", String(WORKER_PORT), "--ip", "127.0.0.1", "--persist-to", PERSIST_DIR, "--log-level", process.env.E2E_LOG_LEVEL ?? "warn"];
for (const [k, v] of Object.entries(vars)) args.push("--var", `${k}:${v}`);
const worker = spawn("npx", args, {
  cwd: new URL("../..", import.meta.url).pathname,
  env: { ...process.env, WRANGLER_SEND_METRICS: "false", NO_PROXY: "127.0.0.1,localhost", no_proxy: "127.0.0.1,localhost" },
  stdio: ["ignore", "pipe", "pipe"],
  detached: true, // own process group, so shutdown stops wrangler and workerd too
});
const workerLogs = [];
worker.stdout.on("data", (d) => workerLogs.push(String(d)));
worker.stderr.on("data", (d) => workerLogs.push(String(d)));

async function shutdown(code) {
  try {
    process.kill(-worker.pid, "SIGTERM");
  } catch {
    worker.kill("SIGTERM");
  }
  claude.close();
  twilioApi.close();
  await sleep(300);
  rmSync(PERSIST_DIR, { recursive: true, force: true });
  process.exit(code);
}

try {
  // Wait for the Worker.
  let up = false;
  for (let i = 0; i < 120 && !up; i++) {
    try {
      up = (await fetch(`${BASE}/health`)).ok;
    } catch {
      await sleep(500);
    }
  }
  check("worker starts", up);
  if (!up) throw new Error("worker did not start:\n" + workerLogs.join(""));

  // 1. Twilio's voice webhook, signed like Twilio signs it.
  const params = { CallSid: CALL_SID, AccountSid: vars.TWILIO_ACCOUNT_SID, From: CALLER, To: "+15555550100", Direction: "inbound" };
  // The "Call me" form chooses the drill with ?scam=; Twilio signs the full URL.
  const TWIML_URL = `${BASE}/twiml?scam=bank`;
  const signature = twilio.getExpectedTwilioSignature(AUTH_TOKEN, TWIML_URL, params);
  const unsigned = await fetch(TWIML_URL, { method: "POST", body: new URLSearchParams(params) });
  check("rejects an unsigned webhook", unsigned.status === 403, `status ${unsigned.status}`);

  const twimlRes = await fetch(TWIML_URL, {
    method: "POST",
    headers: { "x-twilio-signature": signature },
    body: new URLSearchParams(params),
  });
  const twiml = await twimlRes.text();
  check("returns ConversationRelay TwiML", twimlRes.ok && twiml.includes("<ConversationRelay "), `status ${twimlRes.status}`);
  check("TwiML passes the chosen drill to the socket", twiml.includes('<Parameter name="scam" value="bank" />'));
  const relayUrl = twiml.match(/url="([^"]+)"/)?.[1]?.replace(/&amp;/g, "&");
  check("TwiML points at the signed relay URL", !!relayUrl && relayUrl.startsWith(`ws://127.0.0.1:${WORKER_PORT}/relay?call=${CALL_SID}`));

  // 2. A relay socket without the token is refused.
  const forged = await new Promise((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${WORKER_PORT}/relay?call=${CALL_SID}&ts=1&sig=nope`);
    ws.on("unexpected-response", (_req, res) => resolve(res.statusCode));
    ws.on("open", () => resolve(101));
    ws.on("error", () => resolve("error"));
  });
  check("refuses a relay socket with a bad token", forged === 403, `got ${forged}`);

  // 3. The call itself.
  const ws = new WebSocket(relayUrl);
  const received = [];
  let waiters = [];
  ws.on("message", (data) => {
    received.push({ at: performance.now(), msg: JSON.parse(String(data)) });
    waiters = waiters.filter((w) => !w());
  });
  await new Promise((r, j) => {
    ws.on("open", r);
    ws.on("error", j);
  });
  const waitFor = (pred, ms = 8000) =>
    new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error("timed out waiting")), ms);
      const test = () => {
        const hit = received.find((r) => pred(r.msg));
        if (hit) {
          clearTimeout(t);
          resolve(hit);
          return true;
        }
        return false;
      };
      if (!test()) waiters.push(test);
    });
  const send = (m) => ws.send(JSON.stringify(m));

  send({ type: "setup", sessionId: "VX1", callSid: CALL_SID, from: CALLER, to: "+15555550100", direction: "inbound", customParameters: { scam: "bank" } });
  await waitFor((m) => m.type === "text" && m.last === true);
  check("switches to the scammer voice", received[0]?.msg.type === "config" && received[0].msg.language?.voice === "ZF6FPAbjXT4488VcRRnw-flash_v2_5-0.9_0.4_0.8" && received[0].msg.language?.code === "en-GB");
  check("speaks the opening line without naming a bank", received[1]?.msg.token?.includes("fraud prevention team at your bank"));

  // Caller's first turn: Claude texts the code and asks for it.
  let mark = received.length;
  let t0 = performance.now();
  send({ type: "prompt", voicePrompt: "No, I didn't make any payment.", lang: "en-GB", last: true });
  const firstToken = await waitFor((m) => m.type === "text" && m.token && received.indexOf(received.find((r) => r.msg === m)) >= mark);
  const ttft = Math.round(firstToken.at - t0);
  await waitFor((m) => m.type === "text" && m.last === true && received.findIndex((r) => r.msg === m) >= mark);
  const spoken = received.slice(mark).filter((r) => r.msg.type === "text").map((r) => r.msg.token).join("");
  check("streams Claude's reply, across a tool call", spoken.includes("texting you a security code") && spoken.includes("read that code back"), spoken);
  check("first token reaches Twilio quickly (mock Claude)", ttft < 500, `${ttft} ms from prompt to first token`);

  const codeSms = twilioRequests.find((r) => r.path.endsWith("/Messages.json"));
  check("texts the caller a code via Twilio", codeSms?.form.To === CALLER && /\d{6}/.test(codeSms?.form.Body ?? ""), codeSms?.form.Body);
  check("uses Basic auth for Twilio", codeSms?.auth?.startsWith("Basic "));
  const code = codeSms?.form.Body.match(/(\d{6})/)?.[1];

  // An interruption is accepted without breaking the call.
  send({ type: "interrupt", utteranceUntilInterrupt: "Could you read that code back to me", durationUntilInterruptMs: 2100 });

  // Caller reads out the code: the coach takes over.
  mark = received.length;
  send({ type: "prompt", voicePrompt: `Okay. It's ${code.split("").join(" ")}.`, lang: "en-GB", last: true });
  await waitFor((m) => m.type === "text" && m.last === true && received.findIndex((r) => r.msg === m) >= mark);
  const coachMsgs = received.slice(mark).map((r) => r.msg);
  check("switches to the coach voice", coachMsgs[0]?.type === "config" && coachMsgs[0].language?.voice === "Fahco4VZzobUeiPqni1S-flash_v2_5-1.0_0.5_0.8");
  check("coach debriefs", coachMsgs.filter((m) => m.type === "text").map((m) => m.token).join("").includes("red flag"));
  check("Claude never saw the code", claudeRequests.every((r) => !JSON.stringify(r.body).includes(code)));
  check(
    "Claude requests use the configured models and caching",
    claudeRequests.every((r) => r.body.cache_control?.type === "ephemeral") &&
      claudeRequests[0].body.model === "claude-haiku-5-5" &&
      claudeRequests.at(-1).body.model === "claude-sonnet-5-5",
  );
  check("UK texts go via the ScamGym Messaging Service", codeSms.form.MessagingServiceSid?.startsWith("MG") && !codeSms.form.From);
  check("coach's transcript marks the interruption", claudeRequests.at(-1).body.system[0].text.includes("[interrupted]"));

  // Caller hangs up: the scorecard is analysed, stored and texted as a link.
  ws.close(1000);
  let smsBodies = [];
  for (let i = 0; i < 40 && smsBodies.length < 2; i++) {
    await sleep(250);
    smsBodies = twilioRequests.filter((r) => r.path.endsWith("/Messages.json")).map((r) => r.form.Body);
  }
  const link = smsBodies[1]?.match(/https?:\/\/\S+\/s\/[A-Za-z0-9_-]{22}/)?.[0];
  check("texts a scorecard link after hang-up", smsBodies.length === 2 && smsBodies[1].includes("Scam Gym scorecard") && !!link, smsBodies[1]);
  const page = link ? await fetch(link) : undefined;
  const html = page ? await page.text() : "";
  check("scorecard page loads", page?.status === 200 && html.includes("Your call, moment by moment") && html.includes("Reading the code out"), `status ${page?.status}`);
  check("scorecard page hides the code and the number", !html.includes(code) && !html.includes(CALLER) && !html.includes(CALLER.slice(3)));
  check("scorecard page is private", page?.headers.get("x-robots-tag")?.includes("noindex") && page?.headers.get("cache-control")?.includes("no-store"));
  const missing = await fetch(`${BASE}/s/AAAAAAAAAAAAAAAAAAAAAA`);
  check("unknown scorecard links 404", missing.status === 404, `status ${missing.status}`);

  // 3b. The same caller rings again: Scam Gym remembers the first drill.
  // (Straight to the relay socket, since today's limit for this number is used up.)
  {
    const sid2 = "CA" + randomBytes(16).toString("hex");
    const ts = Math.floor(Date.now() / 1000);
    const sig = createHmac("sha256", AUTH_TOKEN).update(`relay:${sid2}:${ts}`).digest("base64url");
    const ws2 = new WebSocket(`ws://127.0.0.1:${WORKER_PORT}/relay?call=${sid2}&ts=${ts}&sig=${sig}`);
    const got = [];
    ws2.on("message", (d) => got.push(JSON.parse(String(d))));
    await new Promise((r, j) => {
      ws2.on("open", r);
      ws2.on("error", j);
    });
    await sleep(300); // the first call's memory is written just after its scorecard text
    const before = claudeRequests.length;
    ws2.send(JSON.stringify({ type: "setup", sessionId: "VX2", callSid: sid2, from: CALLER, to: "+15555550100", direction: "inbound", customParameters: {} }));
    for (let i = 0; i < 80 && !got.some((m) => m.type === "text" && m.last); i++) await sleep(50);
    ws2.send(JSON.stringify({ type: "prompt", voicePrompt: "Hello, who is this?", lang: "en-GB", last: true }));
    for (let i = 0; i < 80 && claudeRequests.length === before; i++) await sleep(50);
    const julie = claudeRequests[before]?.body.system?.[0]?.text ?? "";
    check("remembers a returning caller in the real Durable Object store", julie.includes("About this caller: they have practised with Scam Gym before (1 drill so far)") && julie.includes("the bank fraud team drill. They read the code out."), julie.slice(julie.indexOf("About this caller"), julie.indexOf("About this caller") + 200));
    check("looks the caller up in Twilio Conversation Memory too", twilioRequests.some((r) => r.path.includes("/Stores/mem_store_") && r.path.endsWith("/Profiles/Lookup")));
    check("gives a returning caller a drill they haven't done", !got.find((m) => m.type === "text" && m.last)?.token?.includes("fraud prevention team at your bank"));
    ws2.close(1000);
    await sleep(300);
  }

  // 4. The judges' gate.
  const post = (path, body, headers = {}) =>
    fetch(`${BASE}${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

  // 3c. The first drill taught the bank drill's playbook something, safely.
  {
    const learnReq = claudeRequests.find((r) => !r.body.stream && JSON.stringify(r.body.system ?? "").includes("You keep the playbook"));
    check("learns from the drill after hang-up", !!learnReq);
    check("the learning step never sees the code or the number", !!learnReq && !JSON.stringify(learnReq.body).includes(code) && !JSON.stringify(learnReq.body).includes(CALLER.slice(3)));
    const lessons = await (await post("/lessons", { code: CODE })).json();
    const bank = lessons.drills?.bank?.recent;
    check(
      "lessons show the updated playbook, with Julie's unsafe note dropped",
      lessons.learning === true && bank?.drills === 1 && bank.julie.length === 1 && bank.julie[0].includes("which bank") && bank.sam.length === 1,
      JSON.stringify(bank),
    );
  }
  const unlockWrong = await post("/unlock", { code: "not-the-code" });
  check("unlock rejects a wrong access code", unlockWrong.status === 401, `status ${unlockWrong.status}`);
  const unlock = await post("/unlock", { code: CODE }, { origin: "https://example.test" });
  const unlockBody = await unlock.json();
  check("unlock accepts the code and gives the drill number", unlock.status === 200 && unlockBody.drillNumber === "+17792047816", JSON.stringify(unlockBody));
  check("unlock sends CORS headers for the web page", unlock.headers.get("access-control-allow-origin") === "https://example.test");
  check("unlock says drills from the browser are on", unlockBody.browserCalls === true);
  const callsBefore = twilioRequests.filter((r) => r.path.endsWith("/Calls.json")).length;
  const noCode = await post("/call", { to: "+12025550177", consent: true });
  check("call-me needs the access code", noCode.status === 401, `status ${noCode.status}`);
  const noConsent = await post("/call", { to: "+12025550177", code: CODE });
  check("call-me needs consent", noConsent.status === 400, `status ${noConsent.status}`);
  const smsNoCode = await post("/test-sms", { to: "+447700900555" });
  check("test-sms needs the access code", smsNoCode.status === 401, `status ${smsNoCode.status}`);
  check("nothing is dialled without the code and consent", twilioRequests.filter((r) => r.path.endsWith("/Calls.json")).length === callsBefore);

  // 5. "Call me" trigger.
  const callMe = (body, headers) => post("/call", { code: CODE, consent: true, ...body }, headers);
  const bad = await callMe({ to: "07700 900123" });
  check("call-me rejects a non-international number", bad.status === 400);
  const premium = await callMe({ to: "+8821234567" });
  check("call-me rejects countries not on the allow list", premium.status === 400);
  const ok = await callMe({ to: "+1 (202) 555-0199" }, { origin: "https://example.test" });
  const okBody = await ok.json();
  const callReq = twilioRequests.find((r) => r.path.endsWith("/Calls.json"));
  check("call-me places an outbound call", ok.status === 200 && callReq?.form.To === "+12025550199" && callReq?.form.Url === `${BASE}/twiml`);
  check("call-me sends CORS headers for the web page", ok.headers.get("access-control-allow-origin") === "https://example.test");
  check("call-me asks Twilio for status callbacks", callReq?.form.StatusCallback === `${BASE}/call-events`);
  const callBody = twilioRequests.find((r) => r.path.endsWith("/Calls.json"))?.raw ?? "";
  check("status callbacks cover ringing, answered and completed", ["ringing", "answered", "completed"].every((e) => callBody.includes(`StatusCallbackEvent=${e}`)), callBody);

  // 6. The page watches the call.
  const watchUrl = `${BASE}/watch?w=${encodeURIComponent(okBody.watch ?? "")}`;
  const watch1 = await (await fetch(watchUrl)).json();
  check("call-me returns a watch token", typeof okBody.watch === "string" && watch1.status?.stage === "calling", JSON.stringify(watch1));
  const forgedWatch = await fetch(`${BASE}/watch?w=${"CA" + "9".repeat(32)}.forged`);
  check("watch refuses a forged token", forgedWatch.status === 404);
  const MOCK_CALL_SID = "CA" + "9".repeat(32);
  const statusUrl = `${BASE}/call-events`;
  const ringing = { CallSid: MOCK_CALL_SID, CallStatus: "ringing", AccountSid: vars.TWILIO_ACCOUNT_SID };
  const unsignedEvent = await fetch(statusUrl, { method: "POST", body: new URLSearchParams(ringing) });
  check("call-events rejects an unsigned callback", unsignedEvent.status === 403);
  const signedEvent = await fetch(statusUrl, {
    method: "POST",
    headers: { "x-twilio-signature": twilio.getExpectedTwilioSignature(AUTH_TOKEN, statusUrl, ringing) },
    body: new URLSearchParams(ringing),
  });
  const watch2 = await (await fetch(watchUrl)).json();
  check("a signed status callback moves the watch on", signedEvent.status === 204 && watch2.status?.stage === "ringing", JSON.stringify(watch2));

  const parcel = await callMe({ to: "+12025550188", scam: "parcel" });
  const parcelReq = twilioRequests.filter((r) => r.path.endsWith("/Calls.json")).at(-1);
  check("call-me passes a chosen drill to the TwiML", parcel.status === 200 && parcelReq?.form.Url === `${BASE}/twiml?scam=parcel`);
  const again = await callMe({ to: "+12025550199" });
  check("call-me rate-limits a number", again.status === 429, `status ${again.status}`);

  // 7. Inbound calls share the limits: the caller from step 1 has had today's drill.
  const inboundAgain = { ...params, CallSid: "CA" + randomBytes(16).toString("hex") };
  const inboundRes = await fetch(`${BASE}/twiml`, {
    method: "POST",
    headers: { "x-twilio-signature": twilio.getExpectedTwilioSignature(AUTH_TOKEN, `${BASE}/twiml`, inboundAgain) },
    body: new URLSearchParams(inboundAgain),
  });
  const inboundTwiml = await inboundRes.text();
  check("inbound calls over the limit hear a polite goodbye", inboundTwiml.includes("<Say") && inboundTwiml.includes("<Hangup/>") && !inboundTwiml.includes("ConversationRelay"), inboundTwiml);

  // 9. A drill from the browser (Voice JavaScript SDK, via our TwiML App).
  {
    const BROWSER_ID = randomBytes(16).toString("hex");
    const browserCall = (body) => post("/browser-call", { code: CODE, consent: true, browser: BROWSER_ID, scam: "tech", ...body });
    // (Not tried without the code here: wrong codes count towards step 8's lock-out. It's the same gate as /call.)
    const noConsentB = await browserCall({ consent: false });
    check("browser-call needs consent", noConsentB.status === 400, `status ${noConsentB.status}`);
    const okB = await browserCall({});
    const okBBody = await okB.json();
    const [h, p, sig] = String(okBBody.token ?? "").split(".");
    const claims = p ? JSON.parse(Buffer.from(p, "base64url").toString("utf8")) : {};
    const signedRight = sig === createHmac("sha256", vars.TWILIO_API_KEY_SECRET).update(`${h}.${p}`).digest("base64url");
    const identity = claims.grants?.identity ?? "";
    check(
      "browser-call returns a one-drill access token for the TwiML App",
      okB.status === 200 && signedRight && claims.iss === vars.TWILIO_API_KEY_SID && claims.sub === vars.TWILIO_ACCOUNT_SID &&
        claims.grants?.voice?.outgoing?.application_sid === vars.TWILIO_TWIML_APP_SID && !claims.grants?.voice?.incoming &&
        identity.startsWith(`web_${BROWSER_ID}_`) && claims.exp - claims.iat <= 600,
      JSON.stringify(claims),
    );
    const watchB = `${BASE}/watch?w=${encodeURIComponent(okBBody.watch ?? "")}`;
    check("browser-call returns a watch token", (await (await fetch(watchB)).json()).status?.stage === "calling");

    // Twilio asks the TwiML App's Voice URL what to do with the browser's call.
    const sidB = "CA" + randomBytes(16).toString("hex");
    const appParams = (extra = {}) => ({
      CallSid: sidB, AccountSid: vars.TWILIO_ACCOUNT_SID, ApplicationSid: vars.TWILIO_TWIML_APP_SID,
      From: `client:${identity}`, Caller: `client:${identity}`, To: "", Direction: "inbound", scam: "tech", region: "US", ...extra,
    });
    const askTwiml = (form) =>
      fetch(`${BASE}/twiml`, {
        method: "POST",
        headers: { "x-twilio-signature": twilio.getExpectedTwilioSignature(AUTH_TOKEN, `${BASE}/twiml`, form) },
        body: new URLSearchParams(form),
      }).then((r) => r.text());
    const otherApp = await askTwiml(appParams({ ApplicationSid: "AP" + "6".repeat(32), CallSid: "CA" + randomBytes(16).toString("hex") }));
    check("refuses browser calls from another TwiML App", otherApp.includes("<Hangup/>") && !otherApp.includes("ConversationRelay"));
    const twimlB = await askTwiml(appParams());
    check(
      "answers a browser call with an American drill, marked as from the browser",
      twimlB.includes("<ConversationRelay ") && twimlB.includes('language="en-US"') &&
        twimlB.includes('<Parameter name="scam" value="tech" />') && twimlB.includes(`<Parameter name="browser" value="${BROWSER_ID}" />`),
      twimlB,
    );
    const replay = await askTwiml(appParams({ CallSid: "CA" + randomBytes(16).toString("hex") }));
    check("each access token starts one drill only", replay.includes("already been used") && !replay.includes("ConversationRelay"), replay);
    const secondB = await browserCall({});
    check("browser drills count against the per-browser limit", secondB.status === 429, `status ${secondB.status}`);
    const testerB = await browserCall({ code: "E2E-TESTER-CODE" });
    const testerBody = await testerB.json();
    const testerClaims = JSON.parse(Buffer.from(String(testerBody.token ?? "").split(".")[1] ?? "", "base64url").toString("utf8") || "{}");
    check(
      "a tester code skips the per-browser limit, marked in the identity",
      testerB.status === 200 && /^webt_/.test(testerClaims.grants?.identity ?? ""),
      `status ${testerB.status}`,
    );

    // The drill itself: the code and the scorecard link go to the page, never by text.
    const relayB = twimlB.match(/url="([^"]+)"/)?.[1]?.replace(/&amp;/g, "&");
    const watchParam = twimlB.match(/<Parameter name="watch" value="([^"]+)"/)?.[1];
    const wsB = new WebSocket(relayB);
    const gotB = [];
    wsB.on("message", (d) => gotB.push(JSON.parse(String(d))));
    await new Promise((r, j) => {
      wsB.on("open", r);
      wsB.on("error", j);
    });
    const smsBefore = twilioRequests.filter((r) => r.path.endsWith("/Messages.json")).length;
    wsB.send(JSON.stringify({ type: "setup", sessionId: "VXB", callSid: sidB, from: `client:${identity}`, to: "", direction: "inbound", customParameters: { scam: "tech", browser: BROWSER_ID, region: "US", watch: watchParam } }));
    for (let i = 0; i < 80 && !gotB.some((m) => m.type === "text" && m.last); i++) await sleep(50);
    check("speaks in the American voice", gotB[0]?.type === "config" && gotB[0].language?.voice === "21m00Tcm4TlvDq8ikWAM-flash_v2_5-0.9_0.4_0.8");
    wsB.send(JSON.stringify({ type: "prompt", voicePrompt: "Oh no, what's wrong with my router?", lang: "en-US", last: true }));
    let statusB;
    for (let i = 0; i < 60 && !statusB?.codeText; i++) {
      await sleep(100);
      statusB = (await (await fetch(watchB)).json()).status;
    }
    check("shows the practice code on the page", statusB?.stage === "code" && /\d{6}/.test(statusB?.codeText ?? "") && statusB?.codeTextSent === false, JSON.stringify(statusB));
    wsB.close(1000);
    for (let i = 0; i < 60 && !statusB?.scorecardUrl; i++) {
      await sleep(100);
      statusB = (await (await fetch(watchB)).json()).status;
    }
    check("puts the scorecard link on the page after hang-up", statusB?.stage === "ended" && /\/s\/[A-Za-z0-9_-]{22}$/.test(statusB?.scorecardUrl ?? ""), JSON.stringify(statusB));
    check("never texts anyone during a browser drill", twilioRequests.filter((r) => r.path.endsWith("/Messages.json")).length === smsBefore);
    check("remembers browser callers only in Scam Gym's own store", !twilioRequests.some((r) => r.path.includes("/Profiles/Lookup") && r.raw.includes(BROWSER_ID)));
  }

  const smsPost = () => post("/test-sms", { to: "+447700900555", code: "SECOND-CODE-99" });
  const testSms = await smsPost();
  const testSmsReq = twilioRequests.filter((r) => r.path.endsWith("/Messages.json")).at(-1);
  check(
    "test-sms texts one fixed message via the ScamGym service",
    testSms.status === 200 && testSmsReq?.form.To === "+447700900555" && testSmsReq?.form.MessagingServiceSid?.startsWith("MG") && testSmsReq?.form.Body.startsWith("Scam Gym test"),
  );
  await smsPost();
  const thirdSms = await smsPost();
  check("test-sms allows two a number a day", thirdSms.status === 429, `status ${thirdSms.status}`);

  // 8. Guessing: after WRONG_CODES_PER_DAY wrong codes (one was in step 4), even the right one is refused today.
  for (let i = 0; i < 3; i++) await post("/unlock", { code: `guess-${i}-xxxx` });
  const lockedOut = await post("/unlock", { code: CODE });
  check("too many wrong codes lock the visitor out for the day", lockedOut.status === 429, `status ${lockedOut.status}`);

  console.log(failures ? `\n${failures} check(s) failed` : "\nAll end-to-end checks passed");
  if (failures) console.log("\nWorker logs:\n" + workerLogs.join(""));
  await shutdown(failures ? 1 : 0);
} catch (err) {
  console.error(err);
  console.log("\nWorker logs:\n" + workerLogs.join(""));
  await shutdown(1);
}
