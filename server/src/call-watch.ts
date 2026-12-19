// One small Durable Object per "Call me" call, named by its CallSid: the
// drill's progress for the web page (see watch.ts). It deletes itself
// WATCH_TTL_MS after the call is placed.

import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env";
import { mergeWatch, WATCH_TTL_MS, type WatchStatus, type WatchUpdate } from "./watch";

const KEY = "status";

export class CallWatch extends DurableObject<Env> {
  async update(update: WatchUpdate): Promise<WatchStatus> {
    const current = await this.ctx.storage.get<WatchStatus>(KEY);
    const next = mergeWatch(current, update, Date.now());
    await this.ctx.storage.put(KEY, next);
    if (!current) await this.ctx.storage.setAlarm(Date.now() + WATCH_TTL_MS);
    return next;
  }

  async read(): Promise<WatchStatus | undefined> {
    return this.ctx.storage.get<WatchStatus>(KEY);
  }

  async alarm(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }
}
