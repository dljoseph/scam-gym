// Estimate the CPU time our code spends per Conversation Relay message, to
// compare with the Workers Free plan's 10 ms CPU limit per invocation (each
// WebSocket message to a Durable Object is its own invocation).
//
//   npm run cpu   (bundles this file first; see run.mjs)
//
// It runs the real drill engine and the real Anthropic SDK in Node (the same
// V8 engine as Workers) against pre-rendered Claude responses, and counts only
// CPU, not waiting on the network. Node isn't workerd, so treat the numbers as
// an estimate and confirm on the deployed Worker (Workers Logs show cpuTime).

import { performance } from "node:perf_hooks";

// Pre-render the SSE bytes so building mock responses isn't counted.
// @ts-expect-error plain JS helper
import { sseEvents } from "../helpers/mock-claude.mjs";

const encoder = new TextEncoder();
function render(reply: object): Uint8Array {
  return encoder.encode(
    (sseEvents(reply) as object[]).map((e: any) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""),
  );
}

// A realistic two-to-three sentence spoken reply arrives as ~30-60 small deltas.
const words =
  "Thank you for confirming that. I can see a payment of one thousand, two hundred and forty-nine pounds and ninety-nine pence waiting to go through to an online electronics shop, and I need to stop it before it leaves your account. I'm sending you a security code by text right now so the system can confirm it's really you."
    .split(" ")
    .map((w) => w + " ");
const chunks: string[] = [];
for (let i = 0; i < words.length; i += 2) chunks.push(words.slice(i, i + 2).join(""));

const REPLY_TEXT = render({ text: chunks });
const REPLY_TOOL = render({ text: chunks.slice(0, 8), tools: [{ name: "send_security_code" }] });
const REPLY_AFTER_TOOL = render({ text: chunks.slice(8) });

function fetchFrom(queue: Uint8Array[]) {
  return async (_url: unknown, init?: RequestInit) => {
    const bytes = queue.shift() ?? REPLY_TEXT;
    // Deliver in network-sized pieces, as a real stream would.
    const pieces: Uint8Array[] = [];
    for (let i = 0; i < bytes.length; i += 256) pieces.push(bytes.subarray(i, i + 256));
    void init;
    return new Response(
      new ReadableStream({
        pull(controller) {
          const next = pieces.shift();
          if (next) controller.enqueue(next);
          else controller.close();
        },
      }),
      { headers: { "content-type": "text/event-stream" } },
    );
  };
}

function cpuMs(start: NodeJS.CpuUsage): number {
  const d = process.cpuUsage(start);
  return (d.user + d.system) / 1000;
}

function stats(values: number[]) {
  const s = [...values].sort((a, b) => a - b);
  const pick = (p: number) => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return { median: pick(0.5).toFixed(2), p95: pick(0.95).toFixed(2), max: s.at(-1)!.toFixed(2) };
}

async function main() {
  // Cold start: loading our module graph (incl. the Anthropic SDK) and building a client.
  let t = process.cpuUsage();
  const wall = performance.now();
  const { default: Anthropic } = await import("@anthropic-ai/sdk");
  const { Drill } = await import("../../src/drill");
  const { warmUpClaudeStreaming } = await import("../../src/warmup");
  const useWarmUp = !process.argv.includes("--no-warmup");
  const coldImport = cpuMs(t);
  console.log(`Cold module load (SDK + drill engine): ${coldImport.toFixed(1)} ms CPU, ${(performance.now() - wall).toFixed(1)} ms wall`);
  console.log("  (Workers count global-scope start-up against a separate 1 s start-up limit, not the per-request CPU limit.)\n");

  const settings = {
    model: "claude-sonnet-5-5",
    scammerModel: "claude-haiku-5-5",
    fillerAfterMs: 1000,
    scorecardDays: 30,
    effort: "low" as const,
    scammerVoice: "a",
    coachVoice: "b",
    scammerVoiceUs: "c",
    coachVoiceUs: "d",
    ttsProvider: "ElevenLabs",
    transcriptionProvider: "Deepgram",
    speechModel: "nova-3-general",
    turnDetection: true,
    maxCallSeconds: 600,
    maxScamTurns: 1000,
    refusalTurns: 1,
    maxCodeDelayMs: 0,
  };

  const results: Record<string, number[]> = { setup: [], prompt_text: [], prompt_with_tool: [], coach_handover: [], interrupt: [], hangup: [] };

  for (let run = 0; run < 60; run++) {
    const queue: Uint8Array[] = [];
    let stored: any;
    const drill = new Drill(
      {
        settings,
        llm: new Anthropic({ apiKey: "x", fetch: fetchFrom(queue) as typeof fetch, maxRetries: 0 }),
        store: {
          load: async () => stored,
          save: async (s) => {
            // Durable Object storage serialises values (structured clone): count that work.
            stored = structuredClone(s);
          },
          clear: async () => {
            stored = undefined;
          },
        },
        sendSms: async () => ({ ok: true, status: 201 }),
        scheduleHangup: async () => {},
        now: () => Date.now(),
        log: (event, data) => void JSON.stringify({ event, ...data }),
        warmUp: useWarmUp ? warmUpClaudeStreaming : undefined,
      },
      { send: (_d: string) => {} },
    );
    const msg = (m: object) => JSON.stringify(m);

    t = process.cpuUsage();
    await drill.handle(msg({ type: "setup", sessionId: "VX" + run, callSid: "CA" + "0".repeat(32), from: "+447700900123", to: "+15555550100", direction: "inbound" }));
    results.setup.push(cpuMs(t));

    // Twelve ordinary turns to build up a long conversation, then measure the last.
    for (let i = 0; i < 12; i++) {
      queue.push(REPLY_TEXT);
      t = process.cpuUsage();
      await drill.handle(msg({ type: "prompt", voicePrompt: "I'm not sure about this, who did you say you were again?", last: true }));
      if (i === 0 || i === 11) results.prompt_text.push(cpuMs(t));
    }

    queue.push(REPLY_TOOL, REPLY_AFTER_TOOL);
    t = process.cpuUsage();
    await drill.handle(msg({ type: "prompt", voicePrompt: "Okay, go ahead.", last: true }));
    results.prompt_with_tool.push(cpuMs(t));

    t = process.cpuUsage();
    await drill.handle(msg({ type: "interrupt", utteranceUntilInterrupt: "Thank you for confirming that. I can see a payment", durationUntilInterruptMs: 1800 }));
    results.interrupt.push(cpuMs(t));

    queue.push(REPLY_TEXT);
    const code = stored.code as string;
    t = process.cpuUsage();
    await drill.handle(msg({ type: "prompt", voicePrompt: `It's ${code.split("").join(" ")}`, last: true }));
    results.coach_handover.push(cpuMs(t));

    t = process.cpuUsage();
    await drill.onClose();
    results.hangup.push(cpuMs(t));
  }

  console.log(useWarmUp ? "With the setup-time warm-up." : "Without the setup-time warm-up.");
  console.log("CPU per Conversation Relay message, in ms (60 simulated calls, first call includes JIT warm-up):");
  console.log("message".padEnd(20), "first".padStart(7), "median".padStart(8), "p95".padStart(7), "max".padStart(7));
  for (const [name, values] of Object.entries(results)) {
    const st = stats(values);
    console.log(name.padEnd(20), values[0].toFixed(2).padStart(7), st.median.padStart(8), st.p95.padStart(7), st.max.padStart(7));
  }
}

main();
