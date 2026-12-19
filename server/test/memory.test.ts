import { describe, expect, it } from "vitest";
import {
  addDrill,
  callerKey,
  cleanMemory,
  cleanName,
  deniesName,
  combinedMemory,
  drillMemoryFrom,
  MAX_DRILLS,
  notesForJulie,
  pickScamFor,
  type CallerMemory,
  type MemoryBackend,
  type MemoryPort,
  withoutName,
} from "../src/memory";
import { twilioMemory } from "../src/twilio-memory";
import { createHarness } from "./helpers/harness";

const DAY = 86_400_000;
const now = Date.now();

const parcelMemory: CallerMemory = {
  v: 1,
  firstCallAt: now - 3 * DAY,
  lastCallAt: now - 3 * DAY,
  calls: 1,
  drills: [{ at: now - 3 * DAY, scam: "parcel", outcome: "refused", goodMoves: ["Said they'd check the tracking"], missed: [] }],
};

/** A memory that lives in a variable, recording what was asked of it. */
function fakeMemory(initial?: CallerMemory) {
  let stored = initial;
  const calls = { recall: [] as string[], remember: [] as CallerMemory[], forget: [] as string[] };
  const port: MemoryPort = {
    recall: async (caller) => {
      calls.recall.push(caller);
      return { memory: stored, source: stored ? "fake" : "none" };
    },
    remember: async (_caller, m) => {
      calls.remember.push(structuredClone(m));
      stored = m;
    },
    forget: async (caller) => {
      calls.forget.push(caller);
      stored = undefined;
    },
  };
  return { port, calls, get stored() { return stored; } };
}

describe("what is remembered", () => {
  it("keeps only drills it understands, newest first, a few words each, with digits hidden", () => {
    const m = cleanMemory({
      calls: 9,
      drills: [
        { at: now - DAY, scam: "bank", outcome: "gave_code", goodMoves: [], missed: ["Read out 4 8 2 2 1 9", "x".repeat(200)] },
        { at: now, scam: "tech", outcome: "hung_up", goodMoves: ["Hung up"], missed: [] },
        { at: now, scam: "lottery", outcome: "refused" },
        "nonsense",
      ],
    })!;
    expect(m.drills.map((d) => d.scam)).toEqual(["tech", "bank"]);
    expect(m.drills[1].missed[0]).not.toMatch(/\d/);
    expect(m.drills[1].missed[1].length).toBeLessThanOrEqual(60);
    expect(m.calls).toBe(9);
    expect(cleanMemory({ drills: [] })).toBeUndefined();
    expect(cleanMemory("x")).toBeUndefined();
  });

  it("adds each drill and keeps only the latest few", () => {
    let m: CallerMemory | undefined;
    for (let i = 0; i < MAX_DRILLS + 3; i++) m = addDrill(m, { at: now + i, scam: "bank", outcome: "refused", goodMoves: [], missed: [] });
    expect(m!.calls).toBe(MAX_DRILLS + 3);
    expect(m!.drills).toHaveLength(MAX_DRILLS);
    expect(m!.drills[0].at).toBe(now + MAX_DRILLS + 2);
  });

  it("counts red flags as missed only when the caller gave the code away", () => {
    const moments = [
      { kind: "red_flag" as const, title: "Pressure to act now" },
      { kind: "good_move" as const, title: "Asked which bank" },
    ];
    expect(drillMemoryFrom(now, "bank", "gave_code", moments)).toMatchObject({ goodMoves: ["Asked which bank"], missed: ["Pressure to act now"] });
    expect(drillMemoryFrom(now, "bank", "refused", moments).missed).toEqual([]);
  });

  it("gives a returning caller a drill they haven't done, then the one done longest ago", () => {
    expect(pickScamFor(undefined, () => 0)).toBeUndefined();
    expect(["bank", "tech"]).toContain(pickScamFor(parcelMemory, () => 0.99));
    const all = [
      { at: now, scam: "bank" as const },
      { at: now - DAY, scam: "tech" as const },
      { at: now - 2 * DAY, scam: "parcel" as const },
    ].map((d) => ({ ...d, outcome: "refused" as const, goodMoves: [], missed: [] }));
    expect(pickScamFor({ ...parcelMemory, drills: all }, () => 0)).toBe("parcel");
  });

  it("names our own store's records by a keyed hash, never the number", async () => {
    const a = await callerKey("+447700900123", "secret-one");
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toContain("7700900123");
    expect(await callerKey("+44 7700 900123", "secret-one")).toBe(a);
    expect(await callerKey("+447700900123", "secret-two")).not.toBe(a);
  });

  it("writes Julie's note in character: she uses it but never lets on", () => {
    const note = notesForJulie(parcelMemory, now, "GB");
    expect(note).toContain("(1 drill so far)");
    expect(note).toContain("3 days ago: the parcel delivery fee drill. They refused to give the code. Did well: Said they'd check the tracking.");
    expect(note).toContain("never say or hint that you know them");
    expect(notesForJulie(undefined, now, "GB")).toBe("");
  });
});

describe("memory in two places", () => {
  const backend = (name: string, m: CallerMemory | undefined | Error, delayMs = 0): MemoryBackend & { written: CallerMemory[] } => {
    const written: CallerMemory[] = [];
    return {
      name,
      written,
      recall: () =>
        new Promise((resolve, reject) => setTimeout(() => (m instanceof Error ? reject(m) : resolve(m)), delayMs)),
      remember: async (_c, mem) => {
        if (m instanceof Error) throw m;
        written.push(mem);
      },
      forget: async () => {
        if (m instanceof Error) throw m;
      },
    };
  };

  it("uses the newer of the two answers", async () => {
    const newer = { ...parcelMemory, lastCallAt: now, drills: [{ ...parcelMemory.drills[0], at: now }] };
    const logs: string[] = [];
    const port = combinedMemory([backend("twilio", parcelMemory), backend("scam-gym", newer)], (e) => logs.push(e));
    const r = await port.recall("+447700900123");
    expect(r.source).toBe("scam-gym");
    expect(r.memory?.lastCallAt).toBe(now);
  });

  it("carries on when one store fails or is slow, and starts fresh when both do", async () => {
    const logs: string[] = [];
    const port = combinedMemory([backend("twilio", new Error("503")), backend("scam-gym", parcelMemory)], (e) => logs.push(e), 50);
    expect((await port.recall("+44")).source).toBe("scam-gym");
    expect(logs).toContain("memory.recall_failed");
    const slow = combinedMemory([backend("twilio", parcelMemory, 500), backend("scam-gym", undefined)], () => undefined, 30);
    expect(await slow.recall("+44")).toEqual({ memory: undefined, source: "none" });
  });

  it("writes to both, and says so if a deletion can't be confirmed everywhere", async () => {
    const a = backend("twilio", undefined);
    const b = backend("scam-gym", undefined);
    await combinedMemory([a, b], () => undefined).remember("+44", parcelMemory);
    expect(a.written).toHaveLength(1);
    expect(b.written).toHaveLength(1);
    await expect(combinedMemory([backend("twilio", new Error("down")), b], () => undefined).forget("+44")).rejects.toThrow();
  });
});

describe("returning callers on a call", () => {
  it("gives a returning caller a new drill, a tougher Julie, a welcome back from Sam, and remembers this drill", async () => {
    const mem = fakeMemory(parcelMemory);
    const h = createHarness(
      [
        { text: ["Did you make this payment?"] },
        { text: ["Fine, it's your money."], tools: [{ name: "end_drill", input: { outcome: "refused", reason: "x" } }] },
        { text: ["You did it again."] },
      ],
      {},
      { memory: mem.port, random: () => 0 },
    );
    await h.setup("inbound", null);
    expect(mem.calls.recall).toEqual(["+447700900123"]);
    expect(h.stored?.scenario?.type).not.toBe("parcel");
    await h.say("Hello?");
    const julie = h.claude.requests[0].body.system[0].text as string;
    expect(julie).toContain("About this caller: they have practised with Scam Gym before");
    expect(julie).toContain("the parcel delivery fee drill");
    expect(julie.indexOf("About this caller")).toBeLessThan(julie.indexOf("How you speak:"));
    await h.say("No. I'll ring my bank myself.");
    expect(h.spokenSince(0)).toContain("Hi again, it's Sam");
    const sam = h.claude.requests[2].body.system[0].text as string;
    expect(sam).toContain("Greet them as someone coming back");
    expect(sam).toContain('they can just say "forget me"');
    expect(h.claude.requests[2].body.tools.map((t: { name: string }) => t.name)).toContain("forget_me");
    await h.drill.onClose();
    expect(mem.calls.remember).toHaveLength(1);
    expect(mem.calls.remember[0].calls).toBe(2);
    expect(mem.calls.remember[0].drills[0]).toMatchObject({ outcome: "refused" });
    expect(mem.calls.remember[0].drills[1].scam).toBe("parcel");
  });

  it("treats a first-time caller exactly as before, then tells them about memory and remembers the drill", async () => {
    const mem = fakeMemory();
    const without = createHarness([{ text: ["Hello?"] }], {}, { random: () => 0 });
    await without.setup();
    await without.say("Hi");
    const h = createHarness(
      [{ text: ["Hello?"] }, { tools: [{ name: "end_drill", input: { outcome: "refused", reason: "x" } }] }, { text: ["Well done."] }],
      {},
      { memory: mem.port, random: () => 0 },
    );
    await h.setup();
    await h.say("Hi");
    expect(h.claude.requests[0].body.system[0].text).toBe(without.claude.requests[0].body.system[0].text);
    await h.say("No, I'm hanging up.");
    expect(h.spokenSince(0)).toContain("Hi, I'm Sam");
    expect(h.claude.requests[2].body.system[0].text).toContain("remembers how their drills went for 90 days");
    await h.drill.onClose();
    expect(mem.stored?.calls).toBe(1);
  });

  it("forgets a caller who asks, and doesn't remember this call", async () => {
    const mem = fakeMemory(parcelMemory);
    const h = createHarness(
      [
        { tools: [{ name: "end_drill", input: { outcome: "stopped", reason: "asked" } }] },
        { text: ["Okay."] },
        { text: ["Done."], tools: [{ name: "forget_me" }] },
        { text: ["All gone."] },
      ],
      {},
      { memory: mem.port },
    );
    await h.setup();
    await h.say("Stop the drill please.");
    await h.say("Please forget me.");
    expect(mem.calls.forget).toEqual(["+447700900123"]);
    await h.drill.onClose();
    expect(mem.calls.remember).toHaveLength(0);
    expect(mem.stored).toBeUndefined();
  });

  it("offers Sam no forget tool when Scam Gym remembers nobody", async () => {
    const h = createHarness([{ tools: [{ name: "end_drill", input: { outcome: "stopped", reason: "x" } }] }, { text: ["Okay."] }]);
    await h.setup();
    await h.say("Stop.");
    expect(h.claude.requests[1].body.tools.map((t: { name: string }) => t.name)).toEqual(["send_scorecard", "end_call"]);
    expect(h.claude.requests[1].body.system[0].text).not.toContain("forget me");
  });

  it("starts fresh if memory can't be read", async () => {
    const port: MemoryPort = {
      recall: async () => {
        throw new Error("down");
      },
      remember: async () => undefined,
      forget: async () => undefined,
    };
    const h = createHarness([], {}, { memory: port });
    await h.setup();
    expect(h.stored?.phase).toBe("scam");
    expect(h.stored?.memory).toBeUndefined();
  });
});

describe("a remembered first name", () => {
  const named: CallerMemory = { ...parcelMemory, name: "Darren" };

  it("keeps only something that looks like a first name, capitalised", () => {
    expect(cleanName(" darren. ")).toBe("Darren");
    expect(cleanName("mary-jane")).toBe("Mary-jane");
    expect(cleanName("Siân")).toBe("Siân");
    expect(cleanName("Jean Luc")).toBe("Jean Luc");
    expect(cleanName("O'Neill")).toBe("O'Neill");
    for (const bad of ["", "   ", "4821", "Darren 2", "my name is Darren", "a@b.com", "x".repeat(31), 42, undefined]) expect(cleanName(bad)).toBeUndefined();
  });

  it("is kept with the drills, carried forward, replaced when they agree a new one, and checked when read back", () => {
    const entry = { at: now, scam: "bank" as const, outcome: "refused" as const, goodMoves: [], missed: [] };
    expect(addDrill(parcelMemory, entry).name).toBeUndefined();
    expect(addDrill(parcelMemory, entry, "darren").name).toBe("Darren");
    expect(addDrill(named, entry).name).toBe("Darren");
    expect(addDrill(named, entry, "Daz").name).toBe("Daz");
    expect(cleanMemory({ ...named, name: "Darren 4821" })?.name).toBeUndefined();
    expect(cleanMemory(named)?.name).toBe("Darren");
  });

  it("is hidden from anything kept or shared after the call", () => {
    expect(withoutName("Hello, is that Darren? Darren's not here.", "Darren")).toBe("Hello, is that [name]? [name]'s not here.");
    expect(withoutName("Darrenson rang", "Darren")).toBe("Darrenson rang");
    expect(withoutName("unchanged", undefined)).toBe("unchanged");
  });

  it("knows when whoever answered says they aren't that person", () => {
    for (const no of ["No, this is his wife.", "Nope.", "No sorry", "He's not here, it's his son", "Wrong number", "It's her husband speaking"]) expect(deniesName(no), no).toBe(true);
    for (const yes of ["Yes, speaking.", "Yeah, who's this?", "That's me", "Who's asking?", "Speaking, what's it about?"]) expect(deniesName(yes), yes).toBe(false);
  });

  it("has Julie ask for them by name, Sam welcome them by name and recall their last drill, and keeps the name off the scorecard", async () => {
    const mem = fakeMemory(named);
    const h = createHarness(
      [
        { text: ["Did you make this payment?"] },
        { text: ["Fine, it's your money."], tools: [{ name: "end_drill", input: { outcome: "refused", reason: "x" } }] },
        { text: ["Last time it was the parcel drill."] },
      ],
      {},
      { memory: mem.port, random: () => 0, scorecards: true },
    );
    await h.setup("inbound", null);
    expect(h.spokenSince(0)).toMatch(/^Hello, is that Darren\? This is Julie calling from/);
    await h.say("Yes, speaking.");
    const julie = h.claude.requests[0].body.system[0].text as string;
    expect(julie).toContain("Their first name is Darren");
    expect(julie).toContain("never say or hint that you know them");
    await h.say("No, Darren will ring his bank himself.");
    expect(h.spokenSince(0)).toContain("Hi again, Darren, it's Sam, your Scam Gym coach.");
    const sam = h.claude.requests[2].body;
    expect(sam.system[0].text).toContain("They asked you to remember them as Darren");
    expect(sam.system[0].text).not.toContain("said they aren't Darren");
    expect(sam.system[0].text).not.toMatch(/\{\{|\}\}/);
    expect(julie).not.toMatch(/\{\{|\}\}/);
    expect(sam.system[0].text).toContain("name their last drill and one thing from it");
    expect(sam.system[0].text).toContain("and their name, for 90 days");
    expect(sam.system[0].text).not.toContain("shall I remember your name");
    expect(JSON.stringify(sam.messages)).toContain("remind them of their last drill");
    await h.drill.onClose();
    expect(mem.calls.remember[0].name).toBe("Darren");
    const page = JSON.stringify(h.scorecards[0].transcript);
    expect(page).toContain("is that [name]?");
    expect(page).not.toContain("Darren");
  });

  it("drops the name when someone else answers", async () => {
    const mem = fakeMemory(named);
    const h = createHarness(
      [{ text: ["Sorry, is the account holder there?"] }, { tools: [{ name: "end_drill", input: { outcome: "stopped", reason: "x" } }] }, { text: ["Okay."] }],
      {},
      { memory: mem.port, random: () => 0 },
    );
    await h.setup();
    await h.say("No, this is his wife.");
    await h.say("Stop please.");
    expect(h.spokenSince(0)).toContain("Hi again, it's Sam");
    expect(h.spokenSince(0)).not.toContain("Hi again, Darren");
    expect(h.claude.requests[2].body.system[0].text).toContain("said they aren't Darren");
    expect(h.claude.requests[2].body.system[0].text).not.toContain("They asked you to remember them as Darren");
    expect(h.claude.requests[2].body.system[0].text).not.toMatch(/\{\{|\}\}/);
  });

  it("asks a caller who gave their name, and remembers it only once they say yes", async () => {
    const mem = fakeMemory();
    const h = createHarness(
      [
        { text: ["Thanks Darren."] },
        { tools: [{ name: "end_drill", input: { outcome: "refused", reason: "x" } }] },
        { text: ["Well done. Shall I remember your name?"] },
        { tools: [{ name: "remember_name", input: { name: "darren" } }] },
        { text: ["Will do, Darren."] },
      ],
      {},
      { memory: mem.port, random: () => 0 },
    );
    await h.setup();
    await h.say("Yes, this is Darren.");
    await h.say("No, I'm not giving you anything.");
    const sam = h.claude.requests[2].body;
    expect(sam.system[0].text).toContain("shall I remember your name too");
    expect(sam.tools.map((t: { name: string }) => t.name)).toContain("remember_name");
    await h.say("Yes please.");
    expect(JSON.stringify(h.claude.requests[4].body.messages)).toContain("next time Scam Gym will greet them as Darren");
    await h.drill.onClose();
    expect(mem.stored?.name).toBe("Darren");
  });

  it("keeps no name if they then ask to be forgotten", async () => {
    const mem = fakeMemory();
    const h = createHarness(
      [
        { tools: [{ name: "end_drill", input: { outcome: "stopped", reason: "x" } }] },
        { tools: [{ name: "remember_name", input: { name: "Darren" } }] },
        { text: ["Saved."] },
        { tools: [{ name: "forget_me" }] },
        { text: ["Gone."] },
      ],
      {},
      { memory: mem.port },
    );
    await h.setup();
    await h.say("I'm Darren. Stop the drill.");
    await h.say("Yes, remember my name.");
    await h.say("Actually, forget me.");
    await h.drill.onClose();
    expect(mem.calls.remember).toHaveLength(0);
  });
});

describe("Twilio Conversation Memory", () => {
  function fakeTwilio(profile?: { id: string; traits: Record<string, Record<string, unknown>> }) {
    const requests: { method: string; url: string; body?: any; auth?: string }[] = [];
    const fetchFn = (async (url: string, init: RequestInit) => {
      const body = init.body ? JSON.parse(String(init.body)) : undefined;
      requests.push({ method: init.method!, url, body, auth: (init.headers as Record<string, string>).authorization });
      const path = new URL(url).pathname;
      if (path.endsWith("/Profiles/Lookup")) return Response.json({ normalizedValue: body.value, profiles: profile ? [profile.id] : [] });
      if (init.method === "GET") return profile ? Response.json({ id: profile.id, traits: profile.traits }) : new Response("", { status: 404 });
      if (init.method === "POST" && path.endsWith("/Profiles")) return Response.json({ message: "accepted", id: "mem_profile_new" }, { status: 202 });
      return Response.json({ message: "accepted" }, { status: 202 });
    }) as unknown as typeof fetch;
    const backend = twilioMemory({ storeId: "mem_store_test", username: "SK1", password: "secret", baseUrl: "https://memory.test", fetch: fetchFn });
    return { backend, requests };
  }

  it("finds a caller's profile by phone number and reads Scam Gym's traits", async () => {
    const stored = { drills: JSON.stringify({ firstCallAt: parcelMemory.firstCallAt, drills: parcelMemory.drills }), lastCallAt: parcelMemory.lastCallAt, calls: 1 };
    const t = fakeTwilio({ id: "mem_profile_1", traits: { ScamGym: stored } });
    expect(await t.backend.recall("+447700900123")).toEqual(parcelMemory);
    expect(t.requests[0]).toMatchObject({ method: "POST", url: "https://memory.test/v1/Stores/mem_store_test/Profiles/Lookup", body: { idType: "phone", value: "+447700900123" } });
    expect(t.requests[0].auth).toBe(`Basic ${btoa("SK1:secret")}`);
    expect(t.requests[1].url).toBe("https://memory.test/v1/Stores/mem_store_test/Profiles/mem_profile_1?traitGroups=ScamGym");
  });

  it("treats an unknown number as a first-time caller", async () => {
    expect(await fakeTwilio().backend.recall("+447700900123")).toBeUndefined();
  });

  it("creates a profile for a new caller, updates an existing one, and adds a one-line summary", async () => {
    const fresh = fakeTwilio();
    await fresh.backend.remember("+447700900123", parcelMemory);
    expect(fresh.requests[1]).toMatchObject({ method: "POST", body: { traits: { Contact: { phone: "+447700900123" }, ScamGym: { calls: 1 } } } });
    expect(fresh.requests[2].url).toContain("/Profiles/mem_profile_new/ConversationSummaries");
    expect(fresh.requests[2].body.summaries[0].content).toBe("Scam Gym parcel drill: refused. Did well: Said they'd check the tracking.");
    const known = fakeTwilio({ id: "mem_profile_1", traits: {} });
    await known.backend.remember("+447700900123", parcelMemory);
    expect(known.requests[1]).toMatchObject({ method: "PATCH", url: "https://memory.test/v1/Stores/mem_store_test/Profiles/mem_profile_1" });
    expect(known.requests[1].body.traits.Contact).toBeUndefined();
  });

  it("keeps the name inside the drills trait and reads it back", async () => {
    const named: CallerMemory = { ...parcelMemory, name: "Darren" };
    const fresh = fakeTwilio();
    await fresh.backend.remember("+447700900123", named);
    const traits = fresh.requests[1].body.traits.ScamGym;
    expect(JSON.parse(traits.drills).name).toBe("Darren");
    expect(fresh.requests[2].body.summaries[0].content).not.toContain("Darren");
    const back = fakeTwilio({ id: "mem_profile_1", traits: { ScamGym: traits } });
    expect(await back.backend.recall("+447700900123")).toEqual(named);
  });

  it("deletes the profile to forget a caller", async () => {
    const t = fakeTwilio({ id: "mem_profile_1", traits: {} });
    await t.backend.forget("+447700900123");
    expect(t.requests[1]).toMatchObject({ method: "DELETE", url: "https://memory.test/v1/Stores/mem_store_test/Profiles/mem_profile_1" });
  });
});
