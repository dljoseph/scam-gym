// The judges' gate. "Call me" and the test text only work with an access
// code, so anyone who finds the page can't use it to ring people or run up
// the bill. The codes live in the ACCESS_CODES secret (comma-separated, set
// in the Cloudflare dashboard or with `wrangler secret put`), never in the
// repo. With no codes set, the gate is shut: that's also the kill switch.
//
// Codes are compared without regard to case, spaces or dashes, so
// "sg-7k4m-q2xp" and "SG7K4MQ2XP" both work.
//
// TESTER_CODES (also a secret) are for the maintainer's own testing: they open
// the gate too, and their drills skip the per-number and per-browser limits.
// The daily total still applies, so the bill stays capped.

import type { Env } from "./env";
import { timingSafeEqual } from "./twilio";

export type GateResult = "ok" | "wrong" | "closed";

export function normaliseCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function codeList(value: string | undefined): string[] {
  return (value ?? "")
    .split(",")
    .map(normaliseCode)
    // Short codes could be guessed; ignore them rather than open a weak gate.
    .filter((c) => c.length >= 8);
}

/** Every code that opens the gate: the judges' codes and the testers'. */
export function accessCodes(env: Env): string[] {
  return [...codeList(env.ACCESS_CODES), ...codeList(env.TESTER_CODES)];
}

async function digest(value: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`scam-gym-gate:${value}`)));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function matchesAny(codes: string[], given: unknown): Promise<boolean> {
  if (typeof given !== "string" || given.length > 100) return false;
  const mine = await digest(normaliseCode(given));
  let ok = false;
  for (const code of codes) ok = timingSafeEqual(mine, await digest(code)) || ok;
  return ok;
}

/** Checks a code against ACCESS_CODES and TESTER_CODES in constant time (digests are compared, not the codes). */
export async function checkAccessCode(env: Env, given: unknown): Promise<GateResult> {
  const codes = accessCodes(env);
  if (!codes.length) return "closed";
  return (await matchesAny(codes, given)) ? "ok" : "wrong";
}

/** True for one of the TESTER_CODES, whose drills skip the per-number and per-browser limits. */
export async function isTesterCode(env: Env, given: unknown): Promise<boolean> {
  const codes = codeList(env.TESTER_CODES);
  return codes.length > 0 && (await matchesAny(codes, given));
}

/** The visitor's address, hashed, for counting wrong guesses. */
export async function visitorKey(request: Request): Promise<string> {
  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  return (await digest(`ip:${ip}`)).slice(0, 24);
}
