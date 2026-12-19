// Which memory stores this deployment uses (memory.ts): Scam Gym's own
// Durable Object store whenever CALLER_MEMORY_KEY is set, plus Twilio
// Conversation Memory when TWILIO_MEMORY_STORE_ID is set too. With no key,
// Scam Gym remembers nobody.

import { settings, type Env } from "./env";
import { combinedMemory, type MemoryBackend, type MemoryPort } from "./memory";
import { durableObjectMemory } from "./memory-store";
import { twilioMemory } from "./twilio-memory";

export function memoryFor(env: Env, log: (event: string, data?: Record<string, unknown>) => void): MemoryPort | undefined {
  if (!env.CALLER_MEMORY_KEY || !env.CALLER_MEMORY) return undefined;
  const backends: MemoryBackend[] = [durableObjectMemory(env, env.CALLER_MEMORY_KEY, settings(env).memoryDays)];
  if (env.TWILIO_MEMORY_STORE_ID) {
    backends.unshift(
      twilioMemory({
        storeId: env.TWILIO_MEMORY_STORE_ID,
        username: env.TWILIO_API_KEY_SID || env.TWILIO_ACCOUNT_SID,
        password: env.TWILIO_API_KEY_SECRET || env.TWILIO_AUTH_TOKEN,
        baseUrl: env.TWILIO_MEMORY_BASE || undefined,
      }),
    );
  }
  return combinedMemory(backends, log);
}
