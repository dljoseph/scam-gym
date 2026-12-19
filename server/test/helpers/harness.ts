import Anthropic from "@anthropic-ai/sdk";
import { Drill, type DrillState } from "../../src/drill";
import type { Settings } from "../../src/env";
import type { ScorecardRecord } from "../../src/scorecard";
import type { MemoryPort } from "../../src/memory";
import type { LessonsPort } from "../../src/lessons";
// @ts-expect-error plain JS helper
import { mockClaudeFetch } from "./mock-claude.mjs";

export const TEST_SETTINGS: Settings = {
  model: "claude-sonnet-5-5",
  scammerModel: "claude-sonnet-5-5",
  fillerAfterMs: 0,
  scorecardDays: 30,
  effort: "low",
  scammerVoice: "scammer-voice",
  coachVoice: "coach-voice",
  scammerVoiceUs: "scammer-voice-us",
  coachVoiceUs: "coach-voice-us",
  ttsProvider: "ElevenLabs",
  transcriptionProvider: "Deepgram",
  speechModel: "nova-3-general",
  turnDetection: true,
  maxCallSeconds: 600,
  maxScamTurns: 14,
  // One turn keeps most tests short; the push-back tests set 3, as live.
  refusalTurns: 1,
  maxCodeDelayMs: 12000,
  memoryDays: 90,
};

export interface Reply {
  text?: string[];
  tools?: { name: string; input?: Record<string, unknown> }[];
  stop?: "end_turn" | "tool_use" | "refusal";
  chunkDelayMs?: number;
}

export interface HarnessOptions {
  random?: () => number;
  /** Make every text fail the way Twilio rejects one (default: texts succeed). */
  smsFails?: boolean;
  /** Store scorecard pages (default: off, so texts carry the scorecard). */
  scorecards?: boolean;
  /** Remember callers between calls (default: off). */
  memory?: MemoryPort;
  /** Each drill's playbook of lessons (default: off). */
  lessons?: LessonsPort;
}

export interface Report {
  callSid: string;
  update: Record<string, unknown>;
}

export function createHarness(script: Reply[], overrides: Partial<Settings> = {}, options: HarnessOptions = {}) {
  const claude = mockClaudeFetch(script);
  const sent: Record<string, any>[] = [];
  const sms: { to: string; body: string }[] = [];
  const hangups: number[] = [];
  const sleeps: number[] = [];
  const logs: { event: string; data?: Record<string, unknown> }[] = [];
  const scorecards: ScorecardRecord[] = [];
  const reports: Report[] = [];
  let stored: DrillState | undefined;
  let cleared = false;

  const drill = new Drill(
    {
      settings: { ...TEST_SETTINGS, ...overrides },
      llm: new Anthropic({ apiKey: "test-key", fetch: claude.fetch, maxRetries: 0 }),
      store: {
        load: async () => (stored ? structuredClone(stored) : undefined),
        save: async (s) => {
          stored = structuredClone(s);
        },
        clear: async () => {
          stored = undefined;
          cleared = true;
        },
      },
      sendSms: async (to, body) => {
        sms.push({ to, body });
        return options.smsFails ? { ok: false, status: 400, code: 21612, message: "rejected" } : { ok: true, status: 201 };
      },
      scheduleHangup: async (ms) => {
        hangups.push(ms);
      },
      // Waits return at once; the test sees how long each would have been.
      sleep: async (ms) => {
        sleeps.push(ms);
      },
      now: () => Date.now(),
      random: options.random,
      saveScorecard: options.scorecards
        ? async (record) => {
            scorecards.push(structuredClone(record));
            return `https://scam-gym.test/s/${"A".repeat(22)}`;
          }
        : undefined,
      log: (event, data) => logs.push({ event, data }),
      memory: options.memory,
      memoryDays: options.memory ? 90 : undefined,
      lessons: options.lessons,
      report: async (callSid, update) => {
        reports.push({ callSid, update: { ...update } });
      },
    },
    { send: (data: string) => sent.push(JSON.parse(data)) },
  );

  /** Starts the call; the drill defaults to the bank scam, as the TwiML would pass it. */
  const setup = (direction = "inbound", scam: string | null = "bank", extra: Record<string, string> = {}, from = "+447700900123") =>
    drill.handle(
      JSON.stringify({
        type: "setup",
        sessionId: "VX123",
        callSid: "CA" + "0".repeat(32),
        from,
        to: "+15555550100",
        direction,
        customParameters: { ...(scam ? { scam } : {}), ...extra },
      }),
    );
  const say = (voicePrompt: string) => drill.handle(JSON.stringify({ type: "prompt", voicePrompt, lang: "en-GB", last: true }));

  /** Everything spoken since the last call, joined, plus the message types. */
  const spokenSince = (from: number) =>
    sent
      .slice(from)
      .filter((m) => m.type === "text")
      .map((m) => m.token)
      .join("");

  return {
    drill,
    claude,
    sent,
    sms,
    hangups,
    sleeps,
    logs,
    scorecards,
    reports,
    setup,
    say,
    spokenSince,
    get stored() {
      return stored;
    },
    get cleared() {
      return cleared;
    },
  };
}
