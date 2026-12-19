// Scam Gym call server: the Worker entry point.
//
//   POST /twiml   Twilio voice webhook. Answers with <Connect><ConversationRelay>.
//   GET  /relay   Conversation Relay WebSocket, handed to the call's Durable Object.
//   POST /unlock  Checks a judge's access code; answers with the drill number.
//   POST /call    "Call me" trigger for the web page: Twilio rings the visitor.
//                 Needs the access code and consent. Optional "scam": bank,
//                 parcel or tech (otherwise a surprise). Returns a watch token.
//   GET  /watch   The drill's live progress for the page that placed the call.
//   POST /call-events  Twilio's call status callbacks (ringing, no answer...).
//   POST /test-sms  Texts a number one fixed message, to check texts arrive.
//   POST /lessons What each drill's playbook has learned so far (needs the access code).
//   GET  /s/:id   A caller's scorecard page (private link from the end-of-call text).
//   GET  /health  Liveness check.
//
// The try-it page (../web) is served as static files before the Worker runs
// (the "assets" entry in wrangler.jsonc), so GET / never reaches this code
// when deployed.

import { settings, voiceFor, type Env } from "./env";
import { checkAccessCode, visitorKey } from "./gate";
import type { CallLimiter } from "./limiter";
import { isDiallable } from "./dial";
import { isScamType, localeFor, pickScenario, SCAM_TYPES } from "./locale";
import { DRILL_SKILLS } from "./agent";
import { reviewedLessons } from "./lessons";
import { durableObjectLessons } from "./lessons-store";
import { scamScript } from "./scams";
import { WELCOME_GREETING } from "./prompts";
import { isScorecardId, renderMissingPage, renderScorecardPage } from "./scorecard";
import type { ScorecardStore } from "./scorecard-store";
import {
  conversationRelayTwiml,
  createOutboundCall,
  isValidRelayToken,
  isValidTwilioRequest,
  relayToken,
  sayAndHangupTwiml,
  readWatchToken,
  sendSms,
  watchToken,
} from "./twilio";
import type { CallWatch } from "./call-watch";
import { stageForCallStatus } from "./watch";

export { CallSession } from "./call-session";
export { CallLimiter } from "./limiter";
export { ScorecardStore } from "./scorecard-store";
export { CallWatch } from "./call-watch";
export { CallerMemoryStore } from "./memory-store";
export { LessonsStore } from "./lessons-store";

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    try {
      switch (url.pathname) {
        case "/":
        case "/health":
          return json({ ok: true, service: "scam-gym" });
        case "/twiml":
          return request.method === "POST" ? await handleTwiml(request, env) : methodNotAllowed();
        case "/relay":
          return await handleRelay(request, env);
        case "/unlock":
          if (request.method === "OPTIONS") return corsPreflight(request, env);
          return request.method === "POST" ? await handleUnlock(request, env) : methodNotAllowed();
        case "/call":
          if (request.method === "OPTIONS") return corsPreflight(request, env);
          return request.method === "POST" ? await handleCallMe(request, env) : methodNotAllowed();
        case "/watch":
          if (request.method === "OPTIONS") return corsPreflight(request, env);
          return request.method === "GET" ? await handleWatch(request, env) : methodNotAllowed();
        case "/call-events":
          return request.method === "POST" ? await handleCallEvents(request, env) : methodNotAllowed();
        case "/lessons":
          if (request.method === "OPTIONS") return corsPreflight(request, env);
          return request.method === "POST" ? await handleLessons(request, env) : methodNotAllowed();
        case "/test-sms":
          if (request.method === "OPTIONS") return corsPreflight(request, env);
          return request.method === "POST" ? await handleTestSms(request, env) : methodNotAllowed();
        default:
          if (url.pathname.startsWith("/s/") && request.method === "GET") return await handleScorecard(url, env);
          return new Response("Not found", { status: 404 });
      }
    } catch (err) {
      console.log(JSON.stringify({ event: "worker.error", path: url.pathname, error: String(err) }));
      return new Response("Internal error", { status: 500 });
    }
  },
} satisfies ExportedHandler<Env>;

// ---------------------------------------------------------------------------

const PAGE_HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "private, no-store",
  "x-robots-tag": "noindex, nofollow",
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};

async function handleScorecard(url: URL, env: Env): Promise<Response> {
  const id = url.pathname.slice(3);
  const home = (env.ALLOWED_ORIGINS ?? "").split(",").map((o) => o.trim()).filter(Boolean)[0];
  const record = isScorecardId(id)
    ? await (env.SCORECARDS.get(env.SCORECARDS.idFromName(id)) as DurableObjectStub<ScorecardStore>).read()
    : undefined;
  if (!record) return new Response(renderMissingPage(home), { status: 404, headers: PAGE_HEADERS });
  return new Response(renderScorecardPage(record, home), { headers: PAGE_HEADERS });
}

/** Reads a Twilio webhook's form and checks its signature. */
async function twilioParams(request: Request, env: Env): Promise<Record<string, string> | undefined> {
  const form = await request.formData();
  const params: Record<string, string> = {};
  for (const [key, value] of form.entries()) if (typeof value === "string") params[key] = value;
  if (env.VALIDATE_TWILIO_SIGNATURES !== "false") {
    const valid = await isValidTwilioRequest(
      env.TWILIO_AUTH_TOKEN,
      request.url,
      params,
      request.headers.get("x-twilio-signature"),
    );
    if (!valid) return undefined;
  }
  return params;
}

async function handleTwiml(request: Request, env: Env): Promise<Response> {
  const params = await twilioParams(request, env);
  if (!params) return new Response("Invalid Twilio signature", { status: 403 });

  const callSid = params.CallSid ?? "";
  if (!/^CA[0-9a-f]{32}$/i.test(callSid)) {
    return twiml(sayAndHangupTwiml("Sorry, something went wrong starting your drill. Please try again later."));
  }

  const s = settings(env);
  const outbound = (params.Direction ?? "").startsWith("outbound");
  // The person being drilled: the caller on an inbound call, the called number on an outbound one.
  const drilled = outbound ? params.To ?? "" : params.From ?? "";
  if (!outbound) {
    // Anyone can ring the number, so inbound drills share the "Call me" limits
    // (per number and per day). Outbound calls were counted when they were placed.
    const limit = await limiterFor(env).take(drilled || "unknown", perNumberLimit(env), dailyLimit(env));
    if (!limit.ok) {
      console.log(JSON.stringify({ event: "inbound.limited", reason: limit.reason }));
      return twiml(
        sayAndHangupTwiml(
          limit.reason === "number_limit"
            ? "Thanks for calling Scam Gym. You've had today's drills from this number. Please try again tomorrow."
            : "Thanks for calling Scam Gym. We've reached today's limit for drills. Please try again tomorrow.",
        ),
      );
    }
  }
  const locale = localeFor(drilled);
  // Which drill: chosen by the "Call me" form (?scam=), otherwise a surprise.
  const requested = new URL(request.url).searchParams.get("scam");
  const script = scamScript(locale, pickScenario(locale, Math.random, isScamType(requested) ? requested : undefined));
  const issuedAt = Math.floor(Date.now() / 1000);
  const token = await relayToken(env.TWILIO_AUTH_TOKEN, callSid, issuedAt);
  const origin = new URL(request.url);
  const wsScheme = origin.protocol === "http:" ? "ws:" : "wss:";
  const relayUrl = `${wsScheme}//${origin.host}/relay?call=${callSid}&ts=${issuedAt}&sig=${token}`;

  return twiml(
    conversationRelayTwiml({
      relayUrl,
      welcomeGreeting: WELCOME_GREETING,
      language: locale.language,
      // The welcome and the coach share a voice; the scammer's is switched in by config.
      voice: voiceFor(s, locale.region, "coach"),
      ttsProvider: s.ttsProvider,
      transcriptionProvider: s.transcriptionProvider,
      speechModel: s.speechModel,
      turnDetection: s.turnDetection,
      eotThreshold: s.eotThreshold,
      speechTimeoutMs: s.speechTimeoutMs,
      hints: script.hints,
      parameters: { scam: script.type },
    }),
  );
}

async function handleRelay(request: Request, env: Env): Promise<Response> {
  if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
    return new Response("Expected a WebSocket upgrade", { status: 426 });
  }
  const url = new URL(request.url);
  const callSid = url.searchParams.get("call") ?? "";
  const issuedAt = Number(url.searchParams.get("ts"));
  const token = url.searchParams.get("sig") ?? "";
  if (!(await isValidRelayToken(env.TWILIO_AUTH_TOKEN, callSid, issuedAt, token))) {
    return new Response("Forbidden", { status: 403 });
  }
  const stub = env.CALL_SESSION.get(env.CALL_SESSION.idFromName(callSid));
  return stub.fetch(request);
}

/** The fields the web page sends, as JSON or a form. */
async function readBody(request: Request): Promise<Record<string, unknown>> {
  const type = request.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const body = await request.json().catch(() => ({}));
    return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  }
  const form = await request.formData().catch(() => undefined);
  return form ? Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string")) : {};
}

/** Checks the "to" number for /call and /test-sms. */
function readNumber(body: Record<string, unknown>, env: Env): { to: string; scam?: string } | { error: string } {
  const to = (typeof body.to === "string" ? body.to : "").replace(/[\s()-]/g, "");
  const scam = body.scam;

  if (!/^\+[1-9]\d{7,14}$/.test(to)) {
    return { error: "Enter your number in international format, for example +447700900123." };
  }
  const prefixes = (env.ALLOWED_DIAL_PREFIXES ?? "+1,+44").split(",").map((p) => p.trim()).filter(Boolean);
  if (!prefixes.some((p) => to.startsWith(p))) {
    return { error: "Sorry, Scam Gym can't call that country yet." };
  }
  if (!isDiallable(to)) {
    return { error: "Sorry, Scam Gym can only ring US and Canadian numbers, or UK mobiles and landlines." };
  }
  return isScamType(scam) ? { to, scam } : { to };
}

/**
 * Sends one fixed, harmless text so a tester can check that texts reach their
 * phone before a drill. Same guards as /call, and at most 2 a number a day.
 */
async function handleTestSms(request: Request, env: Env): Promise<Response> {
  const cors = corsHeaders(request, env);
  const body = await readBody(request);
  const shut = await gate(request, env, body.code, cors);
  if (shut) return shut;
  const number = readNumber(body, env);
  if ("error" in number) return json({ ok: false, error: number.error }, 400, cors);
  const limit = await limiterFor(env).take(`sms:${number.to}`, 2, dailyLimit(env));
  if (!limit.ok) return json({ ok: false, error: "That number has had its test texts for today." }, 429, cors);
  const res = await sendSms(
    env,
    number.to,
    "Scam Gym test: texts from Scam Gym are reaching your phone. You don't need to reply.",
  );
  console.log(JSON.stringify({ event: "test_sms.sent", ok: res.ok, status: res.status, code: res.code, message: res.message }));
  if (!res.ok) return json({ ok: false, error: "Twilio didn't accept the text.", code: res.code }, 502, cors);
  return json({ ok: true, message: "Test text sent." }, 200, cors);
}

/**
 * The judges' gate: answers with an error response unless the access code is
 * right. Wrong guesses are counted per visitor and in total, so the code
 * can't be guessed by brute force.
 */
async function gate(request: Request, env: Env, code: unknown, cors: Record<string, string>): Promise<Response | undefined> {
  const limiter = limiterFor(env);
  const visitor = await visitorKey(request);
  const limits = { perVisitor: Number(env.WRONG_CODES_PER_DAY ?? 10) || 10, total: 200 };
  if (!(await limiter.guessAllowed(visitor, limits))) {
    return json({ ok: false, error: "Too many wrong access codes today. Please try again tomorrow." }, 429, cors);
  }
  const result = await checkAccessCode(env, code);
  if (result === "closed") {
    return json({ ok: false, error: "Scam Gym's demo line is closed at the moment." }, 503, cors);
  }
  if (result === "wrong") {
    await limiter.wrongGuess(visitor);
    console.log(JSON.stringify({ event: "gate.wrong_code" }));
    return json({ ok: false, error: "That access code isn't right. Please check it and try again." }, 401, cors);
  }
  return undefined;
}

/** Checks an access code, so the page can unlock the "Try a drill" panel. */
async function handleUnlock(request: Request, env: Env): Promise<Response> {
  const cors = corsHeaders(request, env);
  const body = await readBody(request);
  const shut = await gate(request, env, body.code, cors);
  if (shut) return shut;
  return json(
    {
      ok: true,
      drillNumber: env.TWILIO_PHONE_NUMBER,
      callsPerNumberPerDay: perNumberLimit(env),
      prefixes: (env.ALLOWED_DIAL_PREFIXES ?? "+1,+44").split(",").map((p) => p.trim()).filter(Boolean),
    },
    200,
    cors,
  );
}

/** What Julie and Sam have learned so far, drill by drill: recent lessons and reviewed ones. */
async function handleLessons(request: Request, env: Env): Promise<Response> {
  const cors = corsHeaders(request, env);
  const body = await readBody(request);
  const shut = await gate(request, env, body.code, cors);
  if (shut) return shut;
  const store = env.LESSONS ? durableObjectLessons(env) : undefined;
  const drills: Record<string, unknown> = {};
  for (const scam of SCAM_TYPES) {
    const playbook = store ? await store.read(scam).catch(() => undefined) : undefined;
    drills[scam] = {
      recent: playbook ?? { julie: [], sam: [], drills: 0, updatedAt: 0 },
      reviewed: { julie: reviewedLessons(DRILL_SKILLS[scam], "Julie"), sam: reviewedLessons(DRILL_SKILLS[scam], "Sam") },
    };
  }
  return json({ ok: true, learning: env.LEARNING === "on", drills }, 200, { ...cors, "cache-control": "no-store" });
}

async function handleCallMe(request: Request, env: Env): Promise<Response> {
  const cors = corsHeaders(request, env);
  const body = await readBody(request);
  const shut = await gate(request, env, body.code, cors);
  if (shut) return shut;
  if (body.consent !== true && body.consent !== "true" && body.consent !== "on") {
    return json({ ok: false, error: "Please confirm it's your own number and you agree to a practice scam call." }, 400, cors);
  }
  const number = readNumber(body, env);
  if ("error" in number) return json({ ok: false, error: number.error }, 400, cors);
  const to = number.to;

  const limit = await limiterFor(env).take(to, perNumberLimit(env), dailyLimit(env));
  if (!limit.ok) {
    const error =
      limit.reason === "number_limit"
        ? "That number has had its drills for today. Please try again tomorrow."
        : "Scam Gym has reached today's call limit. Please try again tomorrow.";
    return json({ ok: false, error }, 429, cors);
  }

  const origin = new URL(request.url).origin;
  const twimlUrl = `${origin}/twiml${number.scam ? `?scam=${number.scam}` : ""}`;
  const call = await createOutboundCall(env, to, twimlUrl, settings(env).maxCallSeconds, `${origin}/call-events`);
  console.log(JSON.stringify({ event: "callme.created", ok: call.ok, status: call.status, scam: number.scam ?? "surprise" }));
  if (!call.ok) return json({ ok: false, error: "We couldn't place the call just now. Please try again." }, 502, cors);

  let watch: string | undefined;
  if (call.sid && /^CA[0-9a-f]{32}$/i.test(call.sid)) {
    await watchFor(env, call.sid).update({ stage: "calling", scam: number.scam });
    watch = await watchToken(env.TWILIO_AUTH_TOKEN, call.sid);
  }
  return json({ ok: true, message: "Calling you now. Pick up to start your drill.", watch }, 200, cors);
}

/** The drill's progress, for the page that placed the call. */
async function handleWatch(request: Request, env: Env): Promise<Response> {
  const cors = corsHeaders(request, env);
  const token = new URL(request.url).searchParams.get("w") ?? "";
  const callSid = await readWatchToken(env.TWILIO_AUTH_TOKEN, token);
  if (!callSid) return json({ ok: false, error: "Unknown call." }, 404, { ...cors, "cache-control": "no-store" });
  const status = await watchFor(env, callSid).read();
  if (!status) return json({ ok: false, error: "This call has expired." }, 404, { ...cors, "cache-control": "no-store" });
  return json({ ok: true, status }, 200, { ...cors, "cache-control": "no-store" });
}

/** Twilio's status callbacks for calls placed by "Call me". */
async function handleCallEvents(request: Request, env: Env): Promise<Response> {
  const params = await twilioParams(request, env);
  if (!params) return new Response("Invalid Twilio signature", { status: 403 });
  const callSid = params.CallSid ?? "";
  const update = stageForCallStatus(params.CallStatus ?? "");
  if (update && /^CA[0-9a-f]{32}$/i.test(callSid)) {
    await watchFor(env, callSid).update(update);
    console.log(JSON.stringify({ event: "call.status", status: params.CallStatus }));
  }
  return new Response(null, { status: 204 });
}

function limiterFor(env: Env): DurableObjectStub<CallLimiter> {
  return env.CALL_LIMITER.get(env.CALL_LIMITER.idFromName("global")) as DurableObjectStub<CallLimiter>;
}

function watchFor(env: Env, callSid: string): DurableObjectStub<CallWatch> {
  return env.CALL_WATCH.get(env.CALL_WATCH.idFromName(callSid)) as DurableObjectStub<CallWatch>;
}

function perNumberLimit(env: Env): number {
  return Number(env.CALLS_PER_NUMBER_PER_DAY ?? 3) || 3;
}

function dailyLimit(env: Env): number {
  return Number(env.CALLS_PER_DAY ?? 25) || 25;
}

// ---------------------------------------------------------------------------

function twiml(body: string): Response {
  return new Response(body, { headers: { "content-type": "text/xml; charset=utf-8" } });
}

function json(body: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...headers },
  });
}

function methodNotAllowed(): Response {
  return new Response("Method not allowed", { status: 405 });
}

function corsHeaders(request: Request, env: Env): Record<string, string> {
  const origin = request.headers.get("origin");
  const allowed = (env.ALLOWED_ORIGINS ?? "").split(",").map((o) => o.trim()).filter(Boolean);
  if (!origin || !allowed.includes(origin)) return {};
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type",
    vary: "origin",
  };
}

function corsPreflight(request: Request, env: Env): Response {
  return new Response(null, { status: 204, headers: corsHeaders(request, env) });
}
