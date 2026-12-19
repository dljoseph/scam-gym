// Scam Gym call server: the Worker entry point.
//
//   POST /twiml   Twilio voice webhook. Answers with <Connect><ConversationRelay>.
//   GET  /relay   Conversation Relay WebSocket, handed to the call's Durable Object.
//   POST /call    "Call me" trigger for the web page: Twilio rings the visitor.
//                 Optional "scam": bank, parcel or tech (otherwise a surprise).
//   POST /test-sms  Texts a number one fixed message, to check texts arrive.
//   GET  /s/:id   A caller's scorecard page (private link from the end-of-call text).
//   GET  /health  Liveness check.

import { settings, voiceFor, type Env } from "./env";
import type { CallLimiter } from "./limiter";
import { isScamType, localeFor, pickScenario } from "./locale";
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
  sendSms,
} from "./twilio";

export { CallSession } from "./call-session";
export { CallLimiter } from "./limiter";
export { ScorecardStore } from "./scorecard-store";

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
        case "/call":
          if (request.method === "OPTIONS") return corsPreflight(request, env);
          return request.method === "POST" ? await handleCallMe(request, env) : methodNotAllowed();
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

async function handleTwiml(request: Request, env: Env): Promise<Response> {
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
    if (!valid) return new Response("Invalid Twilio signature", { status: 403 });
  }

  const callSid = params.CallSid ?? "";
  if (!/^CA[0-9a-f]{32}$/i.test(callSid)) {
    return twiml(sayAndHangupTwiml("Sorry, something went wrong starting your drill. Please try again later."));
  }

  const s = settings(env);
  // The person being drilled: the caller on an inbound call, the called number on an outbound one.
  const drilled = (params.Direction ?? "").startsWith("outbound") ? params.To ?? "" : params.From ?? "";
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

/** Reads and checks the "to" number for /call and /test-sms. */
async function readNumber(request: Request, env: Env): Promise<{ to: string; scam?: string } | { error: string }> {
  let to = "";
  let scam: unknown;
  const type = request.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const body = (await request.json().catch(() => ({}))) as { to?: unknown; scam?: unknown };
    to = typeof body.to === "string" ? body.to : "";
    scam = body.scam;
  } else {
    const form = await request.formData().catch(() => undefined);
    const value = form?.get("to");
    to = typeof value === "string" ? value : "";
    scam = form?.get("scam");
  }
  to = to.replace(/[\s()-]/g, "");

  if (!/^\+[1-9]\d{7,14}$/.test(to)) {
    return { error: "Enter your number in international format, for example +447700900123." };
  }
  const prefixes = (env.ALLOWED_DIAL_PREFIXES ?? "+1,+44").split(",").map((p) => p.trim()).filter(Boolean);
  if (!prefixes.some((p) => to.startsWith(p))) {
    return { error: "Sorry, Scam Gym can't call that country yet." };
  }
  return isScamType(scam) ? { to, scam } : { to };
}

/**
 * Sends one fixed, harmless text so a tester can check that texts reach their
 * phone before a drill. Same guards as /call, and at most 2 a number a day.
 */
async function handleTestSms(request: Request, env: Env): Promise<Response> {
  const cors = corsHeaders(request, env);
  const number = await readNumber(request, env);
  if ("error" in number) return json({ ok: false, error: number.error }, 400, cors);
  const limiter = env.CALL_LIMITER.get(env.CALL_LIMITER.idFromName("global")) as DurableObjectStub<CallLimiter>;
  const limit = await limiter.take(`sms:${number.to}`, 2, Number(env.CALLS_PER_DAY ?? 50) || 50);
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

async function handleCallMe(request: Request, env: Env): Promise<Response> {
  const cors = corsHeaders(request, env);
  const number = await readNumber(request, env);
  if ("error" in number) return json({ ok: false, error: number.error }, 400, cors);
  const to = number.to;

  const limiter = env.CALL_LIMITER.get(env.CALL_LIMITER.idFromName("global")) as DurableObjectStub<CallLimiter>;
  const limit = await limiter.take(
    to,
    Number(env.CALLS_PER_NUMBER_PER_DAY ?? 3) || 3,
    Number(env.CALLS_PER_DAY ?? 50) || 50,
  );
  if (!limit.ok) {
    const error =
      limit.reason === "number_limit"
        ? "That number has had its drills for today. Please try again tomorrow."
        : "Scam Gym has reached today's call limit. Please try again tomorrow.";
    return json({ ok: false, error }, 429, cors);
  }

  const twimlUrl = `${new URL(request.url).origin}/twiml${number.scam ? `?scam=${number.scam}` : ""}`;
  const call = await createOutboundCall(env, to, twimlUrl, settings(env).maxCallSeconds);
  console.log(JSON.stringify({ event: "callme.created", ok: call.ok, status: call.status }));
  if (!call.ok) return json({ ok: false, error: "We couldn't place the call just now. Please try again." }, 502, cors);
  return json({ ok: true, message: "Calling you now. Pick up to start your drill." }, 200, cors);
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
    "access-control-allow-methods": "POST, OPTIONS",
    "access-control-allow-headers": "content-type",
    vary: "origin",
  };
}

function corsPreflight(request: Request, env: Env): Response {
  return new Response(null, { status: 204, headers: corsHeaders(request, env) });
}
