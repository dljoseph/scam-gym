// A single Durable Object that rations the "Call me" trigger, so a public
// button can't run up a Twilio bill. Numbers are stored only as hashes and
// the counts reset each UTC day.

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

export class CallLimiter extends DurableObject<Env> {
  async take(number: string, perNumberLimit: number, dailyLimit: number): Promise<LimitResult> {
    const today = new Date().toISOString().slice(0, 10);
    let counts = (await this.ctx.storage.get<DayCounts>("counts")) ?? { day: today, total: 0, perNumber: {} };
    if (counts.day !== today) counts = { day: today, total: 0, perNumber: {} };

    const key = await hashNumber(number);
    if ((counts.perNumber[key] ?? 0) >= perNumberLimit) return { ok: false, reason: "number_limit" };
    if (counts.total >= dailyLimit) return { ok: false, reason: "daily_limit" };

    counts.perNumber[key] = (counts.perNumber[key] ?? 0) + 1;
    counts.total += 1;
    await this.ctx.storage.put("counts", counts);
    return { ok: true };
  }
}
