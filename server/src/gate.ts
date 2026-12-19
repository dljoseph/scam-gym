// The judges' gate. "Call me" and the test text only work with an access
// code, so anyone who finds the page can't use it to ring people or run up
// the bill. The codes live in the ACCESS_CODES secret (comma-separated, set
// in the Cloudflare dashboard or with `wrangler secret put`), never in the
// repo. With no codes set, the gate is shut: that's also the kill switch.
//
// Codes are compared without regard to case, spaces or dashes, so
// "sg-7k4m-q2xp" and "SG7K4MQ2XP" both work.

import type { Env } from "./env";
import { timingSafeEqual } from "./twilio";

export type GateResult = "ok" | "wrong" | "closed";

export function normaliseCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function accessCodes(env: Env): string[] {
  return (env.ACCESS_CODES ?? "")
    .split(",")
    .map(normaliseCode)
    // Short codes could be guessed; ignore them rather than open a weak gate.
    .filter((c) => c.length >= 8);
}

async function digest(value: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`scam-gym-gate:${value}`)));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Checks a code against ACCESS_CODES in constant time (digests are compared, not the codes). */
export async function checkAccessCode(env: Env, given: unknown): Promise<GateResult> {
  const codes = accessCodes(env);
  if (!codes.length) return "closed";
  if (typeof given !== "string" || given.length > 100) return "wrong";
  const mine = await digest(normaliseCode(given));
  let ok = false;
  for (const code of codes) ok = timingSafeEqual(mine, await digest(code)) || ok;
  return ok ? "ok" : "wrong";
}

/** The visitor's address, hashed, for counting wrong guesses. */
export async function visitorKey(request: Request): Promise<string> {
  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  return (await digest(`ip:${ip}`)).slice(0, 24);
}
