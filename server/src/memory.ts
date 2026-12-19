// What Scam Gym remembers about a caller between calls, and how it is used.
//
// A caller's memory is a short list of their past drills: which drill, how it
// ended, what they did well and what caught them out, all in a few words, and
// their first name only if they said yes when Sam asked to remember it. No
// transcript, no recording and no other personal details. It lets Julie be a
// tougher opponent the next time (in character, she is still a stranger),
// lets Sam say "welcome back" and compare with last time, and steers the next
// drill to one they haven't faced. It expires after MEMORY_DAYS, and the
// caller can ask Sam to forget them at any time.
//
// Two places can hold it, behind one interface: Twilio Conversation Memory
// (a profile per phone number) and our own Durable Object, keyed by a keyed
// hash of the number so the number itself is never stored there. Both are
// written after every call; on the next call both are read and the newer one
// wins, so either can fail without the caller noticing. If neither answers in
// time, the drill starts fresh, as for a first-time caller.

import { fill, meta } from "./agent";
import type { ScamType } from "./locale";
import { SCAM_TYPES } from "./locale";
import type { DrillOutcome } from "./prompts";
import { redact } from "./text";

/** One past drill, in a few words. */
export interface DrillMemory {
  /** When it happened (ms since the epoch). */
  at: number;
  scam: ScamType;
  outcome: DrillOutcome;
  /** Up to three short good moves, e.g. "Asked which bank". */
  goodMoves: string[];
  /** Up to three short red flags they missed, e.g. "Pressure to act now". */
  missed: string[];
}

export interface CallerMemory {
  v: 1;
  firstCallAt: number;
  lastCallAt: number;
  /** How many drills they have done in all (the list keeps the latest few). */
  calls: number;
  /** Newest first, at most MAX_DRILLS. */
  drills: DrillMemory[];
  /** Their first name, kept only because they said yes when Sam asked (remember_name). */
  name?: string;
}

export const MAX_DRILLS = 6;

/** Where a caller's memory is kept. Every method may throw or be slow: callers of it time out and carry on. */
export interface MemoryBackend {
  name: string;
  recall(caller: string): Promise<CallerMemory | undefined>;
  remember(caller: string, memory: CallerMemory): Promise<void>;
  forget(caller: string): Promise<void>;
}

/** What the drill engine uses: one memory, wherever it lives. */
export interface MemoryPort {
  recall(caller: string): Promise<{ memory?: CallerMemory; source: string }>;
  remember(caller: string, memory: CallerMemory): Promise<void>;
  forget(caller: string): Promise<void>;
}

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${what} timed out after ${ms} ms`)), ms);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

/**
 * Read every backend at once and keep the newest answer; write and forget
 * everywhere. A backend that fails or is slow is logged and skipped.
 */
export function combinedMemory(
  backends: MemoryBackend[],
  log: (event: string, data?: Record<string, unknown>) => void,
  timeoutMs = 1500,
): MemoryPort {
  return {
    async recall(caller) {
      const results = await Promise.allSettled(
        backends.map((b) => withTimeout(b.recall(caller), timeoutMs, `${b.name} recall`).then((m) => ({ m, b: b.name }))),
      );
      let best: { m?: CallerMemory; b: string } | undefined;
      results.forEach((r, i) => {
        if (r.status === "rejected") {
          log("memory.recall_failed", { backend: backends[i].name, error: String(r.reason).slice(0, 200) });
          return;
        }
        const m = cleanMemory(r.value.m);
        if (m && (!best?.m || m.lastCallAt > best.m.lastCallAt)) best = { m, b: r.value.b };
      });
      return { memory: best?.m, source: best?.m ? best.b : "none" };
    },
    async remember(caller, memory) {
      const results = await Promise.allSettled(backends.map((b) => withTimeout(b.remember(caller, memory), 8000, `${b.name} remember`)));
      results.forEach((r, i) => {
        if (r.status === "rejected") log("memory.remember_failed", { backend: backends[i].name, error: String(r.reason).slice(0, 200) });
      });
    },
    async forget(caller) {
      const results = await Promise.allSettled(backends.map((b) => withTimeout(b.forget(caller), 8000, `${b.name} forget`)));
      results.forEach((r, i) => {
        if (r.status === "rejected") log("memory.forget_failed", { backend: backends[i].name, error: String(r.reason).slice(0, 200) });
      });
      if (results.some((r) => r.status === "rejected")) throw new Error("not every memory store confirmed the deletion");
    },
  };
}

/**
 * A keyed hash of the caller's number (HMAC-SHA256 with a secret), so our own
 * store can find a caller again without ever holding their number. Phone
 * numbers are few enough to guess, so a plain hash wouldn't hide them.
 */
export async function callerKey(phoneNumber: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(phoneNumber.replace(/[^\d+]/g, ""))));
  return Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * A first name as Scam Gym will keep and say it: one or two words of letters
 * (hyphens and apostrophes allowed), capitalised, or nothing if it doesn't
 * look like a name. Never digits, so it can't carry a code or a number.
 */
export function cleanName(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const words = raw
    .normalize("NFC")
    .trim()
    .replace(/[.,!?;:]+$/u, "")
    .split(/\s+/u)
    .filter(Boolean);
  if (!words.length || words.length > 2) return undefined;
  if (!words.every((w) => /^\p{L}[\p{L}'’-]*$/u.test(w))) return undefined;
  const name = words.map((w) => w.charAt(0).toLocaleUpperCase("en-GB") + w.slice(1)).join(" ");
  return name.length <= 30 ? name : undefined;
}

/** Hides a remembered name in text that is kept or shared (the scorecard page, the after-call review). */
export function withoutName(text: string, name: string | undefined): string {
  if (!name) return text;
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.replace(new RegExp(`(?<![\\p{L}])${escaped}(?![\\p{L}])`, "giu"), "[name]");
}

const OUTCOMES: DrillOutcome[] = ["gave_code", "refused", "stopped", "timed_out", "hung_up"];

/** Trust nothing about a stored or fetched memory's shape or size. */
export function cleanMemory(raw: unknown): CallerMemory | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const o = raw as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
  const words = (v: unknown) =>
    (Array.isArray(v) ? v : [])
      .filter((x): x is string => typeof x === "string")
      .map((x) => redact(x).trim().slice(0, 60))
      .filter(Boolean)
      .slice(0, 3);
  const drills = (Array.isArray(o.drills) ? o.drills : [])
    .map((d) => (d ?? {}) as Record<string, unknown>)
    .filter((d) => (SCAM_TYPES as unknown[]).includes(d.scam) && (OUTCOMES as unknown[]).includes(d.outcome) && num(d.at))
    .map((d): DrillMemory => ({ at: num(d.at), scam: d.scam as ScamType, outcome: d.outcome as DrillOutcome, goodMoves: words(d.goodMoves), missed: words(d.missed) }))
    .sort((a, b) => b.at - a.at)
    .slice(0, MAX_DRILLS);
  if (!drills.length) return undefined;
  const name = cleanName(o.name);
  return {
    v: 1,
    firstCallAt: num(o.firstCallAt) || drills[drills.length - 1].at,
    lastCallAt: Math.max(num(o.lastCallAt), drills[0].at),
    calls: Math.max(num(o.calls), drills.length),
    drills,
    ...(name ? { name } : {}),
  };
}

/** Add this call's drill to what we knew (or start a new memory), with the name they agreed to on this call, if any. */
export function addDrill(previous: CallerMemory | undefined, drill: DrillMemory, name?: string): CallerMemory {
  const drills = [drill, ...(previous?.drills ?? [])].slice(0, MAX_DRILLS);
  const keptName = cleanName(name) ?? previous?.name;
  return {
    v: 1,
    firstCallAt: previous?.firstCallAt ?? drill.at,
    lastCallAt: drill.at,
    calls: (previous?.calls ?? 0) + 1,
    drills,
    ...(keptName ? { name: keptName } : {}),
  };
}

/**
 * The drill for a returning caller who didn't choose one: one they haven't
 * done yet, otherwise the one they did longest ago. First-time callers get a
 * random drill.
 */
export function pickScamFor(memory: CallerMemory | undefined, random: () => number): ScamType | undefined {
  if (!memory) return undefined;
  const lastDone = new Map<ScamType, number>();
  for (const d of memory.drills) if (!lastDone.has(d.scam)) lastDone.set(d.scam, d.at);
  const unseen = SCAM_TYPES.filter((t) => !lastDone.has(t));
  if (unseen.length) return unseen[Math.min(unseen.length - 1, Math.floor(random() * unseen.length))];
  return [...SCAM_TYPES].sort((a, b) => (lastDone.get(a) ?? 0) - (lastDone.get(b) ?? 0))[0];
}

// ---------------------------------------------------------------------------
// How memory is shown to Julie and Sam (words in agent/memory/caller-notes.md)

const NOTES = "memory/caller-notes.md";

function whenText(at: number, now: number, region: "GB" | "US"): string {
  const days = Math.floor((now - at) / 86_400_000);
  if (days <= 0) return "earlier today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${days} days ago`;
  return new Intl.DateTimeFormat(region === "GB" ? "en-GB" : "en-US", { day: "numeric", month: "long", timeZone: region === "GB" ? "Europe/London" : "America/New_York" }).format(at);
}

function drillLine(d: DrillMemory, now: number, region: "GB" | "US"): string {
  return fill(NOTES, "Drill line", {
    when: whenText(d.at, now, region),
    drill: fill(NOTES, `Drill name: ${d.scam}`),
    outcome: fill(NOTES, `Outcome: ${d.outcome}`),
    good: d.goodMoves.join("; "),
    missed: d.missed.join("; "),
  });
}

function noteVars(memory: CallerMemory, now: number, region: "GB" | "US", nameDenied: boolean) {
  return {
    calls: `${memory.calls} ${memory.calls === 1 ? "drill" : "drills"}`,
    drills: memory.drills.slice(0, 3).map((d) => drillLine(d, now, region)).join("\n"),
    name: memory.name ?? "",
    scammer_name: meta("identity/julie.md", "name"),
    name_denied: nameDenied && memory.name ? "yes" : "",
  };
}

/** The returning-caller notes for Julie's instructions, or "" for a first-time caller. */
export function notesForJulie(memory: CallerMemory | undefined, now: number, region: "GB" | "US"): string {
  if (!memory) return "";
  return fill(NOTES, "For Julie", noteVars(memory, now, region, false));
}

/**
 * The returning-caller notes for Sam's instructions, or "" for a first-time
 * caller. `nameDenied`: whoever answered said they weren't the remembered name.
 */
export function notesForSam(memory: CallerMemory | undefined, now: number, region: "GB" | "US", nameDenied = false): string {
  if (!memory) return "";
  return fill(NOTES, "For Sam", noteVars(memory, now, region, nameDenied));
}

/**
 * Did the caller's first words say they aren't the person Julie asked for
 * ("Is that Darren?" "No, it's his wife")? Then nobody uses the name.
 */
export function deniesName(firstReply: string): boolean {
  return /^\W*(no|nope|nah|wrong)\b|\bnot (him|her|them|me)\b|\bwrong (number|person)\b|\b(this|it)(?:'s| is) (his|her|their)\b|\bnobody (by|called) that\b/i.test(firstReply);
}

/** This call's drill, in a few words, from the after-call review's moments. */
export function drillMemoryFrom(
  at: number,
  scam: ScamType,
  outcome: DrillOutcome,
  moments: { kind: "red_flag" | "good_move"; title: string }[],
): DrillMemory {
  const titles = (kind: "red_flag" | "good_move") =>
    moments
      .filter((m) => m.kind === kind)
      .map((m) => redact(m.title).trim().slice(0, 60))
      .filter(Boolean)
      .slice(0, 3);
  // Red flags count as "missed" only when the scammer got what she wanted.
  return { at, scam, outcome, goodMoves: titles("good_move"), missed: outcome === "gave_code" ? titles("red_flag") : [] };
}
