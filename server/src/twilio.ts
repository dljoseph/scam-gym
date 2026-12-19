// Twilio helpers: webhook signature checks, TwiML, and the two REST calls we
// make (send an SMS, place an outbound call). Plain fetch keeps the Worker
// small; the Twilio Node SDK doesn't run on Workers.

import type { Env } from "./env";

const encoder = new TextEncoder();

async function hmac(algorithm: "SHA-1" | "SHA-256", key: string, data: string): Promise<Uint8Array> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(key),
    { name: "HMAC", hash: algorithm },
    false,
    ["sign"],
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(data)));
}

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function toBase64Url(bytes: Uint8Array): string {
  return toBase64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Twilio's webhook signature: base64(HMAC-SHA1(authToken, url + sorted(key + value))).
 * https://www.twilio.com/docs/usage/security#validating-requests
 */
export async function twilioSignature(authToken: string, url: string, params: Record<string, string>): Promise<string> {
  const data = Object.keys(params)
    .sort()
    .reduce((acc, key) => acc + key + params[key], url);
  return toBase64(await hmac("SHA-1", authToken, data));
}

export async function isValidTwilioRequest(
  authToken: string,
  url: string,
  params: Record<string, string>,
  signature: string | null,
): Promise<boolean> {
  if (!signature) return false;
  const expected = await twilioSignature(authToken, url, params);
  return timingSafeEqual(expected, signature);
}

// ---------------------------------------------------------------------------
// Relay tokens. The TwiML we return points Conversation Relay at
// wss://…/relay?call=<CallSid>&ts=<issued>&sig=<token>. The token binds the
// WebSocket to one call, so nobody can open a relay socket (and spend Claude
// tokens) without first getting a signed TwiML response from us.

const RELAY_TOKEN_TTL_SECONDS = 30 * 60;

export async function relayToken(secret: string, callSid: string, issuedAt: number): Promise<string> {
  return toBase64Url(await hmac("SHA-256", secret, `relay:${callSid}:${issuedAt}`));
}

// Watch tokens: the web page that started a drill polls /watch?w=<id>.<token>
// for its progress. Only that page has one. The id is the CallSid for "Call
// me", or web_<nonce> for a browser drill (browser.ts), whose CallSid the
// server doesn't know until Twilio asks for the TwiML.

const WATCH_ID = /^(CA[0-9a-f]{32}|web_[0-9a-f]{16})$/i;

export async function watchToken(secret: string, watchId: string): Promise<string> {
  return `${watchId}.${toBase64Url(await hmac("SHA-256", secret, `watch:${watchId}`))}`;
}

/** Returns the watch a token is for, or undefined if it isn't genuine. */
export async function readWatchToken(secret: string, token: string): Promise<string | undefined> {
  const [watchId, sig] = token.split(".");
  if (!watchId || !sig || !WATCH_ID.test(watchId)) return undefined;
  return timingSafeEqual(await watchToken(secret, watchId), token) ? watchId : undefined;
}

// ---------------------------------------------------------------------------
// Access tokens for the Voice JavaScript SDK: a JWT signed with an API key
// (HS256), in the form Twilio's helper libraries make
// (https://www.twilio.com/docs/iam/access-tokens). It lets one browser place
// outgoing calls to our TwiML App, and nothing else: no incoming calls.

export interface VoiceTokenOptions {
  accountSid: string;
  apiKeySid: string;
  apiKeySecret: string;
  /** The TwiML App (AP...) whose Voice URL is our /twiml. */
  appSid: string;
  identity: string;
  ttlSeconds: number;
  nowSeconds?: number;
}

export async function voiceAccessToken(o: VoiceTokenOptions): Promise<string> {
  const now = o.nowSeconds ?? Math.floor(Date.now() / 1000);
  const header = { alg: "HS256", typ: "JWT", cty: "twilio-fpa;v=1" };
  const payload = {
    jti: `${o.apiKeySid}-${now}`,
    iss: o.apiKeySid,
    sub: o.accountSid,
    iat: now,
    exp: now + o.ttlSeconds,
    grants: { identity: o.identity, voice: { outgoing: { application_sid: o.appSid } } },
  };
  const part = (v: unknown) => toBase64Url(encoder.encode(JSON.stringify(v)));
  const unsigned = `${part(header)}.${part(payload)}`;
  return `${unsigned}.${toBase64Url(await hmac("SHA-256", o.apiKeySecret, unsigned))}`;
}

export async function isValidRelayToken(
  secret: string,
  callSid: string,
  issuedAt: number,
  token: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  if (!/^CA[0-9a-f]{32}$/i.test(callSid)) return false;
  if (!Number.isFinite(issuedAt) || nowSeconds - issuedAt > RELAY_TOKEN_TTL_SECONDS || issuedAt - nowSeconds > 60) {
    return false;
  }
  return timingSafeEqual(await relayToken(secret, callSid, issuedAt), token);
}

// ---------------------------------------------------------------------------
// TwiML

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export interface RelayTwimlOptions {
  relayUrl: string;
  welcomeGreeting: string;
  language: string;
  voice: string;
  ttsProvider: string;
  transcriptionProvider: string;
  speechModel: string;
  turnDetection: boolean;
  /** Turn detection's end-of-turn confidence, 0.5 to 0.9 (Twilio's default 0.8). Lower ends turns sooner. */
  eotThreshold?: number;
  /** Longest silence before a turn is forced to end, in ms (Twilio's default 2000 with turn detection). */
  speechTimeoutMs?: number;
  hints: string;
  /** Custom parameters, passed to the WebSocket in the setup message. */
  parameters?: Record<string, string>;
}

export function conversationRelayTwiml(o: RelayTwimlOptions): string {
  const attrs: Record<string, string> = {
    url: o.relayUrl,
    welcomeGreeting: o.welcomeGreeting,
    // The safety intro must be heard in full before the drill starts.
    welcomeGreetingInterruptible: "none",
    language: o.language,
    ttsProvider: o.ttsProvider,
    voice: o.voice,
    transcriptionProvider: o.transcriptionProvider,
    speechModel: o.speechModel,
    interruptible: "speech",
    // "Mm-hm" and "right" shouldn't stop the scammer mid-sentence.
    ignoreBackchannel: "true",
    hints: o.hints,
  };
  if (o.turnDetection) {
    attrs.turnDetection = "true";
    if (o.eotThreshold !== undefined) attrs.eotThreshold = String(o.eotThreshold);
    if (o.speechTimeoutMs !== undefined) attrs.speechTimeout = String(o.speechTimeoutMs);
  }
  const attrText = Object.entries(attrs)
    .map(([k, v]) => `${k}="${escapeXml(v)}"`)
    .join(" ");
  const params = Object.entries(o.parameters ?? {})
    .map(([k, v]) => `<Parameter name="${escapeXml(k)}" value="${escapeXml(v)}" />`)
    .join("");
  const relay = params ? `<ConversationRelay ${attrText}>${params}</ConversationRelay>` : `<ConversationRelay ${attrText} />`;
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Connect>${relay}</Connect></Response>`;
}

export function sayAndHangupTwiml(message: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?><Response><Say language="en-GB">${escapeXml(message)}</Say><Hangup/></Response>`;
}

// ---------------------------------------------------------------------------
// REST

function apiBase(env: Env): string {
  return (env.TWILIO_API_BASE || "https://api.twilio.com").replace(/\/$/, "");
}

async function twilioPost(env: Env, path: string, form: Record<string, string | string[]>): Promise<Response> {
  const url = `${apiBase(env)}/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/${path}`;
  const body = new URLSearchParams();
  for (const [key, value] of Object.entries(form)) {
    for (const v of Array.isArray(value) ? value : [value]) body.append(key, v);
  }
  return fetch(url, {
    method: "POST",
    headers: {
      authorization: "Basic " + btoa(`${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`),
      "content-type": "application/x-www-form-urlencoded",
    },
    body: body.toString(),
  });
}

export interface SmsResult {
  ok: boolean;
  status: number;
  /** Twilio's error code and message when the send was rejected, e.g. 21612. */
  code?: number;
  message?: string;
}

/**
 * UK networks reject texts from overseas long codes (Twilio error 21612), so
 * non-US numbers are texted through a Messaging Service whose sender is the
 * alphanumeric ID "ScamGym". US numbers get the drill's own +1 number.
 */
export function smsSender(env: Env, to: string): Record<string, string> {
  if (!to.startsWith("+1") && env.TWILIO_MESSAGING_SERVICE_SID) {
    return { MessagingServiceSid: env.TWILIO_MESSAGING_SERVICE_SID };
  }
  return { From: env.TWILIO_PHONE_NUMBER };
}

export async function sendSms(env: Env, to: string, body: string): Promise<SmsResult> {
  const res = await twilioPost(env, "Messages.json", { To: to, ...smsSender(env, to), Body: body });
  if (res.ok) {
    // Drain the body so the connection can be reused.
    await res.arrayBuffer();
    return { ok: true, status: res.status };
  }
  const err = (await res.json().catch(() => ({}))) as { code?: unknown; message?: unknown };
  return {
    ok: false,
    status: res.status,
    code: typeof err.code === "number" ? err.code : undefined,
    message: typeof err.message === "string" ? err.message.replace(/\+?\d{7,}/g, "[number]").slice(0, 200) : undefined,
  };
}

export async function createOutboundCall(
  env: Env,
  to: string,
  twimlUrl: string,
  timeLimitSeconds: number,
  statusCallbackUrl?: string,
): Promise<{ ok: boolean; status: number; sid?: string }> {
  const form: Record<string, string | string[]> = {
    To: to,
    From: env.TWILIO_PHONE_NUMBER,
    Url: twimlUrl,
    Method: "POST",
    TimeLimit: String(timeLimitSeconds),
  };
  if (statusCallbackUrl) {
    // Lets the web page show "ringing", "no answer" and so on.
    form.StatusCallback = statusCallbackUrl;
    form.StatusCallbackMethod = "POST";
    form.StatusCallbackEvent = ["ringing", "answered", "completed"];
  }
  const res = await twilioPost(env, "Calls.json", form);
  const data = (await res.json().catch(() => ({}))) as { sid?: string };
  return { ok: res.ok, status: res.status, sid: data.sid };
}
