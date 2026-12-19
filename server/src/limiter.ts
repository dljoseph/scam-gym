// A single Durable Object that rations the "Call me" trigger and inbound
// calls, so a public page or a known number can't run up a Twilio bill, and
// counts wrong access-code guesses. Numbers and addresses are stored only as
// hashes and the counts reset each UTC day.

import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env";

interface DayCounts {
  day: string;
  total: number;
  perNumber: Record<string, number>;
}

export interface LimitResult {
  ok: boolean;
  reason?: "number_limit" | "daily_limit";
}

async function hashNumber(number: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`scam-gym:${number}`));
  return [...new Uint8Array(digest).slice(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export interface GuessLimits {
  /** Wrong guesses allowed from one visitor a day. */
  perVisitor: number;
  /** Wrong guesses allowed from everyone together a day, before the gate shuts for the day. */
  total: number;
}

export class CallLimiter extends DurableObject<Env> {
  /** Whether this visitor may try an access code now. */
  async guessAllowed(visitor: string, limits: GuessLimits): Promise<boolean> {
    const counts = await this.day("guesses");
    return (counts.perNumber[visitor] ?? 0) < limits.perVisitor && counts.total < limits.total;
  }

  /** Counts one wrong access code. */
  async wrongGuess(visitor: string): Promise<void> {
    const counts = await this.day("guesses");
    counts.perNumber[visitor] = (counts.perNumber[visitor] ?? 0) + 1;
    counts.total += 1;
    await this.ctx.storage.put("guesses", counts);
  }

  private async day(key: string): Promise<DayCounts> {
    const today = new Date().toISOString().slice(0, 10);
    const counts = await this.ctx.storage.get<DayCounts>(key);
    return counts && counts.day === today ? counts : { day: today, total: 0, perNumber: {} };
  }

  async take(number: string, perNumberLimit: number, dailyLimit: number): Promise<LimitResult> {
    const counts = await this.day("counts");
    const key = await hashNumber(number);
    if ((counts.perNumber[key] ?? 0) >= perNumberLimit) return { ok: false, reason: "number_limit" };
    if (counts.total >= dailyLimit) return { ok: false, reason: "daily_limit" };

    counts.perNumber[key] = (counts.perNumber[key] ?? 0) + 1;
    counts.total += 1;
    await this.ctx.storage.put("counts", counts);
    return { ok: true };
  }
}
