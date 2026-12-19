// Scam Gym's own store of callers' memories: one small Durable Object per
// caller, named by a keyed hash of their number (memory.ts, callerKey), so
// the number itself is never stored here. Each record deletes itself when its
// alarm fires, MEMORY_DAYS after the caller's latest drill.

import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env";
import { callerKey, cleanMemory, type CallerMemory, type MemoryBackend } from "./memory";

const KEY = "memory";

export class CallerMemoryStore extends DurableObject<Env> {
  async read(): Promise<CallerMemory | undefined> {
    const record = await this.ctx.storage.get<{ memory: CallerMemory; expiresAt: number }>(KEY);
    if (!record) return undefined;
    if (record.expiresAt <= Date.now()) {
      await this.ctx.storage.deleteAll();
      return undefined;
    }
    return record.memory;
  }

  async write(memory: CallerMemory, expiresAt: number): Promise<void> {
    await this.ctx.storage.put(KEY, { memory, expiresAt });
    await this.ctx.storage.setAlarm(expiresAt);
  }

  async forget(): Promise<void> {
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  async alarm(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }
}

/** The Durable Object store as a memory backend. */
export function durableObjectMemory(env: Env, secret: string, days: number): MemoryBackend {
  const stub = async (caller: string) =>
    env.CALLER_MEMORY.get(env.CALLER_MEMORY.idFromName(await callerKey(caller, secret))) as DurableObjectStub<CallerMemoryStore>;
  return {
    name: "scam-gym",
    recall: async (caller) => cleanMemory(await (await stub(caller)).read()),
    remember: async (caller, memory) => (await stub(caller)).write(memory, memory.lastCallAt + days * 86_400_000),
    forget: async (caller) => (await stub(caller)).forget(),
  };
}
