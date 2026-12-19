// Twilio Conversation Memory as a memory backend: one Memory profile per
// caller, found by their phone number (Twilio's identity resolution).
//
//   Lookup   POST /v1/Stores/{store}/Profiles/Lookup   {"idType":"phone","value":"+44..."}
//   Read     GET  /v1/Stores/{store}/Profiles/{id}?traitGroups=ScamGym
//   Create   POST /v1/Stores/{store}/Profiles          {"traits":{"Contact":{"phone":...},"ScamGym":{...}}}
//   Update   PATCH /v1/Stores/{store}/Profiles/{id}    {"traits":{"ScamGym":{...}}}
//   Summary  POST /v1/Stores/{store}/Profiles/{id}/ConversationSummaries
//   Forget   DELETE /v1/Stores/{store}/Profiles/{id}
//
// Docs: https://www.twilio.com/docs/conversations/memory and
// https://www.twilio.com/docs/api/memory. Writes are accepted asynchronously
// (202), which is why our own store is written too and the newer of the two
// is used on the next call.
//
// The store needs the "Contact" trait group with "phone" as an identifier,
// and a "ScamGym" trait group with three traits: drills (String), lastCallAt
// (Number) and calls (Number). server/README.md ("Caller memory") says how
// to set it up.

import { cleanMemory, type CallerMemory, type MemoryBackend } from "./memory";

export interface TwilioMemoryConfig {
  storeId: string;
  /** API key SID and secret (recommended), or the account SID and auth token. */
  username: string;
  password: string;
  baseUrl?: string;
  fetch?: typeof fetch;
}

const GROUP = "ScamGym";

export function twilioMemory(cfg: TwilioMemoryConfig): MemoryBackend {
  const base = `${(cfg.baseUrl ?? "https://memory.twilio.com").replace(/\/$/, "")}/v1/Stores/${encodeURIComponent(cfg.storeId)}`;
  const doFetch = cfg.fetch ?? fetch;
  const auth = `Basic ${btoa(`${cfg.username}:${cfg.password}`)}`;

  async function call(method: string, path: string, body?: unknown): Promise<Response> {
    const res = await doFetch(`${base}${path}`, {
      method,
      headers: { authorization: auth, accept: "application/json", ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok && res.status !== 404) {
      const text = await res.text().catch(() => "");
      throw new Error(`Twilio Memory ${method} ${path.split("?")[0]}: ${res.status} ${text.slice(0, 200)}`);
    }
    return res;
  }

  async function profileId(phone: string): Promise<string | undefined> {
    const res = await call("POST", "/Profiles/Lookup", { idType: "phone", value: phone });
    if (res.status === 404) return undefined;
    const data = (await res.json()) as { profiles?: unknown };
    const ids = Array.isArray(data.profiles) ? data.profiles.filter((p): p is string => typeof p === "string") : [];
    return ids[0];
  }

  function traits(memory: CallerMemory): Record<string, unknown> {
    // The name (kept only with the caller's yes) travels inside the drills trait, so the store needs no extra trait.
    return {
      drills: JSON.stringify({ firstCallAt: memory.firstCallAt, drills: memory.drills, ...(memory.name ? { name: memory.name } : {}) }),
      lastCallAt: memory.lastCallAt,
      calls: memory.calls,
    };
  }

  // Twilio finds profiles by phone number. A browser caller (browser:<id>,
  // browser.ts) has none, so only Scam Gym's own store remembers them.
  const isPhone = (caller: string) => /^\+[1-9]\d{7,14}$/.test(caller);

  return {
    name: "twilio",
    async recall(phone) {
      if (!isPhone(phone)) return undefined;
      const id = await profileId(phone);
      if (!id) return undefined;
      const res = await call("GET", `/Profiles/${encodeURIComponent(id)}?traitGroups=${GROUP}`);
      if (res.status === 404) return undefined;
      const data = (await res.json()) as { traits?: Record<string, Record<string, unknown>> };
      const t = data.traits?.[GROUP];
      if (!t || typeof t.drills !== "string") return undefined;
      let stored: { firstCallAt?: number; drills?: unknown; name?: unknown } = {};
      try {
        stored = JSON.parse(t.drills);
      } catch {
        return undefined;
      }
      return cleanMemory({ firstCallAt: stored.firstCallAt, drills: stored.drills, name: stored.name, lastCallAt: t.lastCallAt, calls: t.calls });
    },
    async remember(phone, memory) {
      if (!isPhone(phone)) return;
      const id = await profileId(phone);
      let target = id;
      if (id) {
        await call("PATCH", `/Profiles/${encodeURIComponent(id)}`, { traits: { [GROUP]: traits(memory) } });
      } else {
        const res = await call("POST", "/Profiles", { traits: { Contact: { phone }, [GROUP]: traits(memory) } });
        target = ((await res.json().catch(() => ({}))) as { id?: string }).id;
      }
      // A one-line summary of the drill as well, so it shows in Twilio's own view
      // of the profile and in Conversation Memory's recall. Best effort.
      const d = memory.drills[0];
      if (target && d) {
        await call("POST", `/Profiles/${encodeURIComponent(target)}/ConversationSummaries`, {
          summaries: [
            {
              source: "scam-gym",
              content: `Scam Gym ${d.scam} drill: ${d.outcome.replace("_", " ")}.${d.goodMoves.length ? ` Did well: ${d.goodMoves.join("; ")}.` : ""}${d.missed.length ? ` Caught out by: ${d.missed.join("; ")}.` : ""}`,
              occurredAt: new Date(d.at).toISOString(),
            },
          ],
        }).catch(() => undefined);
      }
    },
    async forget(phone) {
      if (!isPhone(phone)) return;
      const id = await profileId(phone);
      if (id) await call("DELETE", `/Profiles/${encodeURIComponent(id)}`);
    },
  };
}
