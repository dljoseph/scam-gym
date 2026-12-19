// The drill engine: one instance per phone call. It speaks Conversation
// Relay's WebSocket protocol on one side and Claude's streaming Messages API
// on the other, and owns the drill's rules (code detection, phase switch from
// scammer to coach, scorecard). It has no Cloudflare dependencies, so it runs
// unchanged inside the Durable Object and in Node tests.

import type Anthropic from "@anthropic-ai/sdk";
import type {
  BetaContentBlockParam,
  BetaMessageParam,
  BetaToolUnion,
  BetaToolUseBlock,
  MessageCreateParamsStreaming,
} from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { type Settings, voiceFor } from "./env";
import { coachSystemPrompt, FALLBACK_LINE, handoverLine, handoverNext, SCAMMER_FILLERS, scammerSystemPrompt, type DrillOutcome } from "./prompts";
import { learnFromDrill, lessonsForJulie, lessonsForSam, worthLearningFrom, type LessonsPort, type Playbook } from "./lessons";
import {
  addDrill,
  cleanName,
  deniesName,
  drillMemoryFrom,
  notesForJulie,
  notesForSam,
  pickScamFor,
  withoutName,
  type CallerMemory,
  type MemoryPort,
} from "./memory";
import { toolsFor } from "./agent";
import { isScamType, localeFor, pickScenario, type Locale, type Region, type Scenario } from "./locale";
import { browserCallerKey, browserRegion, isBrowserId } from "./browser";
import { openingLine, scamScript } from "./scams";
import { timeOfYear } from "./season";
import { analyseDrill, type Analysis } from "./analysis";
import type { ScorecardRecord, ScorecardStory } from "./scorecard";
import { generateCode, readOutCode, redact, spokenDigits } from "./text";
import type { WatchUpdate } from "./watch";

export type Phase = "scam" | "coach" | "done";

export interface TranscriptLine {
  /** Seconds since the drill started. */
  t: number;
  who: "caller" | "scammer" | "coach";
  text: string;
}

export interface DrillState {
  callSid: string;
  sessionId: string;
  /** The caller's own number: the only number we ever text. For a browser drill, browser:<id> (never texted). */
  callerNumber: string;
  startedAt: number;
  /** Placed by "Call me": the web page that placed it is watching its progress. */
  outbound?: boolean;
  /** A drill from the browser (browser.ts): the code and scorecard link go to the page, not by text. */
  browser?: boolean;
  /** The country a browser caller chose (a phone caller's comes from their number). */
  region?: Region;
  /** The watch the page follows, when it isn't named by the CallSid (browser drills). */
  watchId?: string;
  phase: Phase;
  /** This call's drill and story: which shops, fees and amounts the scammer mentions. */
  scenario?: Scenario;
  outcome?: DrillOutcome;
  /** The drill's transcript as it stood at the handover, for the coach's prompt. */
  coachTranscript?: string;
  code?: string;
  codeSentAt?: number;
  /** Caller turns since the code was texted: a refusal can't come before one. */
  callerTurnsSinceCode?: number;
  scamTurns: number;
  /** Claude conversation for the current phase (append-only). */
  messages: BetaMessageParam[];
  transcript: TranscriptLine[];
  /** What the caller heard of our last reply before they interrupted it. */
  pendingInterruptNote?: string;
  scorecardSent: boolean;
  /** What the coach chose for the scorecard; it is texted after the call. */
  coachCard?: Scorecard;
  /** What Scam Gym remembered about this caller when the call started (returning callers only). */
  memory?: CallerMemory;
  /** The caller asked to be forgotten: nothing about this call is remembered. */
  forgotten?: boolean;
  /** Julie's opening asked for the caller by their remembered name. */
  namedOpening?: boolean;
  /** Whoever answered said they weren't the remembered name, so nobody uses it. */
  nameDenied?: boolean;
  /** The first name the caller agreed, on this call, to have remembered (remember_name). */
  newName?: string;
  /** The drill's recent lessons when the call started, so prompts stay the same all call. */
  playbook?: Playbook;
}

export interface DrillStore {
  load(): Promise<DrillState | undefined>;
  save(state: DrillState): Promise<void>;
  clear(): Promise<void>;
}

export interface RelaySocket {
  send(data: string): void;
}

export interface DrillDeps {
  settings: Settings;
  llm: Anthropic;
  store: DrillStore;
  sendSms(to: string, body: string): Promise<{ ok: boolean; status: number; code?: number; message?: string }>;
  /** Ask the platform to end the call after a delay (lets the last words play). */
  scheduleHangup(delayMs: number): Promise<void>;
  now(): number;
  log(event: string, data?: Record<string, unknown>): void;
  /** Store a scorecard page and return its private link (optional: without it, texts carry the scorecard). */
  saveScorecard?(record: ScorecardRecord): Promise<string>;
  /** Random numbers for picking the scenario and fillers (tests pass a fixed one). */
  random?(): number;
  /** Optional: pre-compile the streaming path while the welcome greeting plays. */
  warmUp?(): Promise<void>;
  /** Optional: tell the web page that started the drill how it is going (by watch: CallSid or web_<nonce>). */
  report?(watchId: string, update: WatchUpdate): Promise<void>;
  /** Optional: remember callers between calls (memory.ts). Without it, every caller is new. */
  memory?: MemoryPort;
  /** Days a caller's memory is kept, for Sam to tell them. */
  memoryDays?: number;
  /** Optional: each drill's playbook of recent lessons (lessons.ts). Without it, nothing is learned. */
  lessons?: LessonsPort;
  /** Optional: wait (tests pass one that returns at once). Default: a timer. */
  sleep?(ms: number): Promise<void>;
}

// ---------------------------------------------------------------------------
// Conversation Relay messages (https://www.twilio.com/docs/voice/conversationrelay/websocket-messages)

interface SetupMessage {
  type: "setup";
  sessionId: string;
  callSid: string;
  from: string;
  to: string;
  direction?: string;
  customParameters?: Record<string, string>;
}
interface PromptMessage {
  type: "prompt";
  voicePrompt: string;
  lang?: string;
  last?: boolean;
}
interface InterruptMessage {
  type: "interrupt";
  utteranceUntilInterrupt: string;
  durationUntilInterruptMs?: number;
}
interface OtherMessage {
  type: "dtmf" | "error" | "info";
  [key: string]: unknown;
}
type RelayMessage = SetupMessage | PromptMessage | InterruptMessage | OtherMessage;

// ---------------------------------------------------------------------------
// Tools: each is described in agent/tools/<name>.md, and each character's
// identity file lists the ones it may use.
export const SCAM_TOOLS = toolsFor("identity/julie.md") as BetaToolUnion[];
export const COACH_TOOLS = toolsFor("identity/sam.md") as BetaToolUnion[];
/** Sam's tools when Scam Gym doesn't remember callers: there is nothing to forget. */
const MEMORY_TOOLS = ["forget_me", "remember_name"];
const COACH_TOOLS_WITHOUT_MEMORY = COACH_TOOLS.filter((t) => !MEMORY_TOOLS.includes((t as { name?: string }).name ?? ""));

/** Strips a matching acknowledgement from the start of the reply after a filler. */
const LEADING_ACK = /^\s*(?:okay|ok|right|alright|all right|mm-hm|mhm|mm|i see|sure)\b[,.!?]*\s*/i;
const MAX_TOOL_ROUNDS = 4;

/** Per-model request settings: thinking off (or as low as it goes) for voice latency. */
export function modelOptions(model: string, effort: Settings["effort"]): Partial<MessageCreateParamsStreaming> {
  if (model.startsWith("claude-sonnet-5-5")) {
    return {
      thinking: { type: "between_tools" } as MessageCreateParamsStreaming["thinking"],
      output_config: { effort },
      // Retries some declines on another model instead of failing the turn.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    };
  }
  if (model.startsWith("claude-opus-5-5")) {
    return {
      output_config: { effort },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    };
  }
  if (model.startsWith("claude-haiku-5-5")) {
    return { thinking: { type: "disabled" }, output_config: { effort } };
  }
  return {};
}

export class Drill {
  private state?: DrillState;
  private turnSeq = 0;
  private abortController?: AbortController;
  /** When the caller will have heard everything sent so far (an estimate, ms since epoch). */
  private speechEndsAt = 0;
  /** How fast the current voice speaks, in characters a second. */
  private charsPerSecond = SPOKEN_CHARS_PER_SECOND;
  private activeTurn?: Promise<void>;
  private lastFiller?: string;

  constructor(
    private readonly deps: DrillDeps,
    /** Replaced by the Durable Object when it wakes from hibernation. */
    public socket: RelaySocket,
  ) {}

  /** Handle one raw WebSocket message from Conversation Relay. */
  async handle(raw: string): Promise<void> {
    let msg: RelayMessage;
    try {
      msg = JSON.parse(raw) as RelayMessage;
    } catch {
      this.deps.log("relay.bad_json");
      return;
    }
    switch (msg.type) {
      case "setup":
        return this.onSetup(msg as SetupMessage);
      case "prompt":
        return this.onPrompt(msg as PromptMessage);
      case "interrupt":
        return this.onInterrupt(msg as InterruptMessage);
      case "error":
        this.deps.log("relay.error", { description: String((msg as OtherMessage).description ?? "") });
        return;
      default:
        return;
    }
  }

  /** The WebSocket closed: the caller hung up or the call ended. */
  async onClose(): Promise<void> {
    this.cancelTurn();
    const s = await this.loadState();
    if (!s) return;
    if (s.phase === "scam") {
      s.outcome = s.outcome ?? "hung_up";
    }
    let analysis: Analysis | undefined;
    if (!s.scorecardSent && s.outcome) {
      analysis = await this.finishScorecard(s);
    }
    await this.rememberDrill(s, analysis);
    await this.learnFrom(s, analysis);
    this.deps.log("drill.closed", {
      outcome: s.outcome,
      phase: s.phase,
      seconds: Math.round((this.deps.now() - s.startedAt) / 1000),
      scamTurns: s.scamTurns,
    });
    s.phase = "done";
    await this.report(s, { stage: "ended", outcome: s.outcome });
    // Nothing about the call outlives it.
    await this.deps.store.clear();
    this.state = undefined;
  }

  // -------------------------------------------------------------------------

  private async loadState(): Promise<DrillState | undefined> {
    if (!this.state) {
      this.state = await this.deps.store.load();
      // Calls that started before there was more than one drill.
      const sc = this.state?.scenario as (Scenario & { type?: string }) | undefined;
      if (sc && !sc.type) (sc as { type: string }).type = "bank";
    }
    return this.state;
  }

  /** Progress for the watching web page ("Call me" and browser drills). Never fails the call. */
  private async report(s: DrillState, update: WatchUpdate): Promise<void> {
    if (!(s.outbound || s.browser) || !this.deps.report) return;
    try {
      await this.deps.report(s.watchId ?? s.callSid, update);
    } catch (err) {
      this.deps.log("watch.report_failed", { error: String(err).slice(0, 200) });
    }
  }

  private send(message: Record<string, unknown>): void {
    try {
      this.socket.send(JSON.stringify(message));
    } catch (err) {
      this.deps.log("relay.send_failed", { error: String(err) });
    }
  }

  private speak(token: string, last: boolean): void {
    this.send({ type: "text", token, last });
    if (token) {
      // Text reaches Twilio far faster than it is spoken: keep a running
      // estimate of when the caller will have heard everything sent so far.
      const now = this.deps.now();
      this.speechEndsAt = Math.max(this.speechEndsAt, now + TTS_START_MS) + (token.length / this.charsPerSecond) * 1000;
    }
  }

  /**
   * Waits until the caller has heard what was sent so far (at most `maxMs`),
   * so the code text doesn't arrive before Julie has said she's sending it.
   * An interruption (the caller talking over her) ends the wait at once.
   */
  private async waitForSpeech(maxMs: number, leadMs: number): Promise<void> {
    const wait = Math.min(this.speechEndsAt - this.deps.now() - leadMs, maxMs);
    if (wait <= 0) return;
    this.deps.log("code.held", { ms: Math.round(wait) });
    const signal = this.abortController?.signal;
    if (signal?.aborted) return;
    const sleep = this.deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    await new Promise<void>((resolve) => {
      const done = () => {
        signal?.removeEventListener("abort", done);
        resolve();
      };
      signal?.addEventListener("abort", done);
      void sleep(wait).then(done);
    });
  }

  private switchVoice(s: DrillState, role: "scammer" | "coach"): void {
    const { region, language } = localeFor(s.callerNumber, s.region);
    const voice = voiceFor(this.deps.settings, region, role);
    this.charsPerSecond = SPOKEN_CHARS_PER_SECOND * voiceSpeed(voice);
    // Dynamic Configuration: takes effect from the next text we send.
    this.send({ type: "config", language: { code: language, voice } });
  }

  /** How long to wait before hanging up, so the goodbye just finishes first. */
  private hangupDelayMs(): number {
    const left = Math.max(0, this.speechEndsAt - this.deps.now());
    return Math.min(Math.round(left) + HANGUP_TAIL_MS, MAX_HANGUP_DELAY_MS);
  }

  private elapsed(s: DrillState): number {
    return Math.round((this.deps.now() - s.startedAt) / 100) / 10;
  }

  private async onSetup(msg: SetupMessage): Promise<void> {
    const existing = await this.loadState();
    if (existing && existing.sessionId === msg.sessionId) {
      // Conversation Relay reconnected to the same session: carry on.
      this.deps.log("drill.reconnected", { phase: existing.phase });
      return;
    }
    const outbound = (msg.direction ?? "").startsWith("outbound");
    // A drill from the browser: our TwiML set these parameters (index.ts), so they can be trusted.
    const params = msg.customParameters ?? {};
    const browser = isBrowserId(params.browser) ? params.browser : undefined;
    const region = browser ? browserRegion(params.region) : undefined;
    const callerNumber = browser ? browserCallerKey(browser) : outbound ? msg.to : msg.from;
    const startedAt = this.deps.now();
    const locale = localeFor(callerNumber, region);
    // A returning caller: read what we remember while the welcome greeting is
    // still playing, so it adds no wait. If it's slow or fails, start fresh.
    let memory: CallerMemory | undefined;
    if (this.deps.memory) {
      const recalled = await this.deps.memory.recall(callerNumber).catch(() => ({ memory: undefined, source: "error" }));
      memory = recalled.memory;
      this.deps.log("memory.recalled", { source: recalled.source, drills: memory?.drills.length ?? 0, calls: memory?.calls ?? 0 });
    }
    // The drill is chosen in the TwiML (a "scam" parameter); otherwise one a
    // returning caller hasn't done yet, or a surprise.
    const requested = msg.customParameters?.scam;
    const random = this.deps.random ?? Math.random;
    const scenario: Scenario = {
      ...pickScenario(locale, this.deps.random, isScamType(requested) ? requested : pickScamFor(memory, random)),
      when: timeOfYear(locale.region, new Date(startedAt)),
    };
    // What earlier drills of this kind have taught Julie and Sam.
    let playbook: Playbook | undefined;
    if (this.deps.lessons) {
      playbook = await Promise.race([
        this.deps.lessons.read(scenario.type),
        new Promise<undefined>((resolve) => setTimeout(resolve, 1000)),
      ]).catch((err) => {
        this.deps.log("lessons.read_failed", { error: String(err).slice(0, 200) });
        return undefined;
      });
    }
    // A returning caller who let Sam remember their first name is asked for by it.
    const opening = openingLine(locale, scenario, memory?.name);
    const s: DrillState = {
      callSid: msg.callSid,
      sessionId: msg.sessionId,
      callerNumber,
      startedAt,
      outbound,
      ...(browser ? { browser: true, region, ...(params.watch ? { watchId: params.watch } : {}) } : {}),
      phase: "scam",
      scenario,
      scamTurns: 0,
      messages: [
        { role: "user", content: "[The phone call has connected and the caller has answered.]" },
        { role: "assistant", content: opening },
      ],
      transcript: [],
      scorecardSent: false,
      ...(memory ? { memory } : {}),
      ...(memory?.name ? { namedOpening: true } : {}),
      ...(playbook ? { playbook } : {}),
    };
    this.state = s;
    this.switchVoice(s, "scammer");
    // A scripted opening line: no model round trip before the first words.
    this.speak(opening, true);
    s.transcript.push({ t: this.elapsed(s), who: "scammer", text: opening });
    await this.deps.store.save(s);
    void this.report(s, { stage: "scam", scam: scenario.type });
    this.deps.log("drill.started", {
      direction: browser ? "browser" : msg.direction ?? "unknown",
      scam: scenario.type,
      ...(scenario.type === "bank" ? { merchant: scenario.charge.merchant, testMerchant: scenario.testMerchant } : {}),
      ...(scenario.type === "parcel" ? { shop: scenario.shop, fee: scenario.fee.name } : {}),
      season: scenario.when?.season?.name ?? null,
      returning: Boolean(memory),
      named: Boolean(memory?.name),
    });
    await this.deps.warmUp?.().catch((err) => this.deps.log("warmup.failed", { error: String(err) }));
  }

  private async onPrompt(msg: PromptMessage): Promise<void> {
    if (msg.last === false) return; // partial prompt; wait for the full turn
    const s = await this.loadState();
    if (!s || s.phase === "done") return;
    const text = (msg.voicePrompt ?? "").trim();
    if (!text) return;

    // A new caller turn supersedes whatever we were still generating, and by
    // now they have heard (or talked over) everything we'd said.
    this.cancelTurn();
    this.speechEndsAt = 0;
    if (this.activeTurn) await this.activeTurn.catch(() => undefined);

    s.transcript.push({ t: this.elapsed(s), who: "caller", text });
    this.deps.log("caller.prompt", { phase: s.phase, text: redact(text) });

    if (s.phase === "scam") {
      s.scamTurns++;
      // "Is that Darren?" "No, it's his wife": then neither Julie nor Sam uses the name.
      if (s.namedOpening && s.scamTurns === 1 && deniesName(text)) {
        s.nameDenied = true;
        this.deps.log("memory.name_denied");
      }
      if (s.codeSentAt) s.callerTurnsSinceCode = (s.callerTurnsSinceCode ?? 0) + 1;
      if (s.code && readOutCode(spokenDigits(text), s.code)) {
        this.deps.log("drill.code_read_out", { afterSeconds: Math.round((this.deps.now() - (s.codeSentAt ?? s.startedAt)) / 1000) });
        return this.startTurn((id) => this.endScam(s, "gave_code", id));
      }
      if (s.scamTurns > this.deps.settings.maxScamTurns) {
        return this.startTurn((id) => this.endScam(s, "timed_out", id));
      }
    }

    this.appendUser(s, this.withInterruptNote(s, text));
    return this.startTurn((id) => this.runTurn(s, id));
  }

  private async onInterrupt(msg: InterruptMessage): Promise<void> {
    const s = await this.loadState();
    if (!s) return;
    this.cancelTurn();
    this.speechEndsAt = 0; // Twilio stops speaking when the caller talks over it
    if (s.phase === "done") {
      // They talked over the goodbye ("Bye!"), which stops it: hang up now.
      this.deps.log("caller.interrupt", { heardChars: (msg.utteranceUntilInterrupt ?? "").trim().length, phase: "done" });
      await this.deps.scheduleHangup(this.hangupDelayMs());
      return;
    }
    const heard = (msg.utteranceUntilInterrupt ?? "").trim();
    // Keep the history append-only: note what was actually heard and send it
    // with the caller's next turn, rather than editing earlier messages.
    s.pendingInterruptNote = heard;
    const last = [...s.transcript].reverse().find((l) => l.who !== "caller");
    if (last && heard && last.text.includes(heard)) {
      last.text = last.text.slice(0, last.text.indexOf(heard) + heard.length) + " [interrupted]";
    }
    this.deps.log("caller.interrupt", { heardChars: heard.length });
    await this.deps.store.save(s);
  }

  private withInterruptNote(s: DrillState, text: string): string {
    const heard = s.pendingInterruptNote;
    s.pendingInterruptNote = undefined;
    if (heard === undefined) return text;
    const note = heard
      ? `[The caller interrupted you. They only heard you say: "${heard}"]`
      : "[The caller interrupted you before hearing your last reply.]";
    return `${note}\n${text}`;
  }

  private appendUser(s: DrillState, content: string | BetaContentBlockParam[]): void {
    const last = s.messages[s.messages.length - 1];
    if (last && last.role === "user") {
      // Merge rather than send two user turns in a row.
      const asBlocks = (c: BetaMessageParam["content"]): BetaContentBlockParam[] =>
        typeof c === "string" ? [{ type: "text", text: c }] : ((c ?? []) as BetaContentBlockParam[]);
      last.content = [...asBlocks(last.content), ...asBlocks(content)];
      return;
    }
    s.messages.push({ role: "user", content });
  }

  private cancelTurn(): void {
    this.turnSeq++;
    this.abortController?.abort();
    this.abortController = undefined;
  }

  private startTurn(fn: (turnId: number) => Promise<void>): Promise<void> {
    const id = this.turnSeq;
    const turn = fn(id).catch((err) => this.deps.log("turn.failed", { error: String(err) }));
    this.activeTurn = turn;
    return turn;
  }

  private isCurrent(turnId: number): boolean {
    return turnId === this.turnSeq;
  }

  /**
   * One assistant reply: stream Claude's text straight to Conversation Relay,
   * run any tools, loop until Claude ends its turn.
   */
  private async runTurn(s: DrillState, turnId: number): Promise<void> {
    const who = s.phase === "scam" ? "scammer" : "coach";
    // After a restart the voice was chosen earlier: match its pace again.
    this.charsPerSecond =
      SPOKEN_CHARS_PER_SECOND * voiceSpeed(voiceFor(this.deps.settings, localeFor(s.callerNumber, s.region).region, who));
    const locale = localeFor(s.callerNumber, s.region);
    const scenario = (s.scenario ??= pickScenario(locale, this.deps.random));
    const system =
      s.phase === "scam"
        ? scammerSystemPrompt(locale, scenario, notesForJulie(s.memory, s.startedAt, locale.region), lessonsForJulie(scenario.type, s.playbook))
        : // Frozen at the handover, so the system prompt (and its cache) stays the same all debrief.
          coachSystemPrompt(locale, scenario, s.outcome ?? "timed_out", s.coachTranscript ?? transcriptText(s), {
            returningCaller: notesForSam(s.memory, s.startedAt, locale.region, s.nameDenied),
            memoryDays: this.deps.memory && !s.forgotten ? this.deps.memoryDays : undefined,
            name: s.memory?.name,
            learned: lessonsForSam(scenario.type, s.playbook),
            browser: s.browser,
          });
    const tools = s.phase === "scam" ? SCAM_TOOLS : this.deps.memory ? COACH_TOOLS : COACH_TOOLS_WITHOUT_MEMORY;
    const { effort, fillerAfterMs } = this.deps.settings;
    const model = s.phase === "scam" ? this.deps.settings.scammerModel : this.deps.settings.model;

    let spoken = "";
    let streamedThisRound = "";
    let finished = false;
    const startedAt = this.deps.now();
    let firstTokenMs: number | undefined;
    let usage: { input: number; cacheRead: number; cacheWrite: number; output: number } | undefined;

    // If the reply is slow to start, say a short acknowledgement so the caller
    // doesn't hear dead air; the start of the reply is then held back briefly
    // so it doesn't repeat the acknowledgement ("Okay. Okay, so...").
    let filler: string | undefined;
    let lead: string | undefined; // buffered start of the reply after a filler
    const fillerTimer =
      s.phase === "scam" && fillerAfterMs > 0
        ? setTimeout(() => {
            if (firstTokenMs !== undefined || spoken || !this.isCurrent(turnId)) return;
            filler = this.pickFiller();
            this.speak(filler + " ", false);
            spoken = filler + " ";
            lead = "";
          }, fillerAfterMs)
        : undefined;
    const flushLead = () => {
      if (lead === undefined) return;
      let text = lead.replace(LEADING_ACK, "");
      if (text !== lead) text = text.charAt(0).toUpperCase() + text.slice(1);
      lead = undefined;
      if (text) {
        this.speak(text, false);
        spoken += text;
      }
    };

    try {
      for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
        const controller = new AbortController();
        this.abortController = controller;
        streamedThisRound = "";

        const stream = this.deps.llm.beta.messages.stream(
          {
            model,
            max_tokens: 1024,
            system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
            tools,
            // One tool at a time: call 3's scammer sent the code and ended the
            // drill in the same breath.
            tool_choice: { type: "auto", disable_parallel_tool_use: true },
            messages: s.messages,
            // Cache the growing conversation too, so each turn re-reads it cheaply.
            cache_control: { type: "ephemeral" },
            ...modelOptions(model, effort),
          },
          { signal: controller.signal },
        );

        for await (const event of stream) {
          if (!this.isCurrent(turnId)) break;
          if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
            const token = event.delta.text;
            if (!token) continue;
            if (firstTokenMs === undefined) firstTokenMs = this.deps.now() - startedAt;
            streamedThisRound += token;
            if (lead !== undefined) {
              lead += token;
              // Wait for the first two words, enough to spot "Okay," or "I see.".
              if (/\S+\s+\S+\s/.test(lead) || lead.length > 24) flushLead();
              continue;
            }
            this.speak(token, false);
            spoken += token;
          }
        }

        if (!this.isCurrent(turnId)) {
          lead = undefined; // cancelled: don't speak the held-back words
          controller.abort();
          // Record what we had said so far as our reply, so the next request is valid.
          if (streamedThisRound) s.messages.push({ role: "assistant", content: streamedThisRound });
          this.recordSpoken(s, who, spoken);
          return;
        }

        flushLead();
        const message = await stream.finalMessage();
        const u = message.usage;
        usage = {
          input: (usage?.input ?? 0) + (u.input_tokens ?? 0),
          cacheRead: (usage?.cacheRead ?? 0) + (u.cache_read_input_tokens ?? 0),
          cacheWrite: (usage?.cacheWrite ?? 0) + (u.cache_creation_input_tokens ?? 0),
          output: (usage?.output ?? 0) + (u.output_tokens ?? 0),
        };
        if (message.stop_reason === "refusal") {
          this.deps.log("llm.refusal", { phase: s.phase, category: message.stop_details?.category ?? null });
          if (s.phase === "scam") {
            if (spoken) this.speak("", true);
            finished = true;
            return this.endScam(s, "stopped", turnId);
          }
          const line = "Sorry, I can't help with that one. Is there anything else about the drill you'd like to go over?";
          this.speak(line, false);
          spoken += line;
          s.messages.push({ role: "assistant", content: line });
          break;
        }

        s.messages.push({ role: "assistant", content: message.content as BetaContentBlockParam[] });
        const toolUses = message.content.filter((b): b is BetaToolUseBlock => b.type === "tool_use");
        if (message.stop_reason !== "tool_use" || toolUses.length === 0) break;

        const results: BetaContentBlockParam[] = [];
        let next: "continue" | "end_scam" | "hang_up" = "continue";
        let endOutcome: DrillOutcome = "refused";
        for (const use of toolUses) {
          const outcome = await this.runTool(s, use);
          results.push({ type: "tool_result", tool_use_id: use.id, content: outcome.result, is_error: outcome.isError });
          if (outcome.endScam) {
            next = "end_scam";
            endOutcome = outcome.endScam;
          }
          if (outcome.hangUp) next = "hang_up";
        }
        this.appendUser(s, results);

        if (next === "end_scam") {
          this.recordSpoken(s, who, spoken);
          if (spoken) this.speak("", true);
          finished = true;
          return this.endScam(s, endOutcome, turnId);
        }
        if (next === "hang_up") {
          this.recordSpoken(s, who, spoken);
          this.speak("", true);
          finished = true;
          s.phase = "done";
          await this.deps.store.save(s);
          // The goodbye started playing while it streamed: hang up as soon
          // as it should have finished, not a whole goodbye after the stream.
          const delayMs = this.hangupDelayMs();
          this.deps.log("call.goodbye", { chars: spoken.length, totalMs: this.deps.now() - startedAt, hangupInMs: delayMs });
          await this.deps.scheduleHangup(delayMs);
          return;
        }
      }
    } catch (err) {
      if (!this.isCurrent(turnId)) {
        // Cancelled mid-stream by an interrupt or a new caller turn.
        if (streamedThisRound) s.messages.push({ role: "assistant", content: streamedThisRound });
        this.recordSpoken(s, who, spoken);
        return;
      }
      this.deps.log("llm.error", { error: String(err) });
      if (firstTokenMs === undefined) {
        this.speak(FALLBACK_LINE, false);
        spoken += FALLBACK_LINE;
        s.messages.push({ role: "assistant", content: FALLBACK_LINE });
      }
    } finally {
      clearTimeout(fillerTimer);
      if (this.isCurrent(turnId)) flushLead();
      if (!finished && this.isCurrent(turnId)) {
        this.speak("", true);
        this.recordSpoken(s, who, spoken);
        await this.deps.store.save(s);
        this.deps.log("turn.done", {
          phase: s.phase,
          model,
          firstTokenMs: firstTokenMs ?? null,
          totalMs: this.deps.now() - startedAt,
          chars: spoken.length,
          filler: filler ?? null,
          ...(usage ?? {}),
        });
      }
    }
  }

  private pickFiller(): string {
    const options = SCAMMER_FILLERS.filter((f) => f !== this.lastFiller);
    const random = this.deps.random ?? Math.random;
    const choice = options[Math.min(options.length - 1, Math.floor(random() * options.length))];
    this.lastFiller = choice;
    return choice;
  }

  private recordSpoken(s: DrillState, who: TranscriptLine["who"], text: string): void {
    let line = text.trim();
    if (!line) return;
    // An interrupt that landed while we were still generating: keep only what was heard.
    const heard = s.pendingInterruptNote;
    if (heard && line.includes(heard)) line = line.slice(0, line.indexOf(heard) + heard.length) + " [interrupted]";
    s.transcript.push({ t: this.elapsed(s), who, text: line });
  }

  private async runTool(
    s: DrillState,
    use: BetaToolUseBlock,
  ): Promise<{ result: string; isError?: boolean; endScam?: DrillOutcome; hangUp?: boolean }> {
    const input = (use.input ?? {}) as Record<string, unknown>;
    this.deps.log("tool.call", { name: use.name });
    switch (use.name) {
      case "send_security_code": {
        if (s.codeSentAt) {
          return { result: "The code was already sent. Don't send another; if it hasn't arrived, reassure them it can take a minute." };
        }
        const code = generateCode();
        const locale = localeFor(s.callerNumber, s.region);
        const script = scamScript(locale, (s.scenario ??= pickScenario(locale, this.deps.random)));
        const codeText = script.codeText(code);
        // Julie usually says "I'm sending you a code now" just before this
        // tool, but her words take seconds to speak, so hold the text until
        // she has said them (a real text takes a moment to arrive, so a phone
        // gets it a little sooner).
        await this.waitForSpeech(this.deps.settings.maxCodeDelayMs, s.browser ? 0 : SMS_LEAD_MS);
        // A browser drill has no phone: the page shows the text instead, as if it had arrived.
        const sms = s.browser ? { ok: true, status: 0 } : await this.deps.sendSms(s.callerNumber, codeText);
        s.codeSentAt = this.deps.now();
        // The page shows the same text, for testers whose texts don't arrive.
        void this.report(s, { stage: "code", codeText, codeTextSent: s.browser ? false : sms.ok });
        if (sms.ok) s.code = code;
        else this.deps.log("sms.failed", { kind: "code", status: sms.status, code: sms.code, message: sms.message });
        // The scammer is told the same either way, so a failed text never
        // turns into "the system has a problem" straight away on the call.
        return {
          result:
            "The code is on its way by text. You do not know it. In one short sentence, tell the caller it's on its way and to let you know when it arrives, then stop and wait for them.",
        };
      }
      case "end_drill": {
        const outcome: DrillOutcome = input.outcome === "stopped" ? "stopped" : "refused";
        if (outcome === "refused" && s.codeSentAt && !s.callerTurnsSinceCode) {
          // The caller hasn't even had a chance to answer about the code yet.
          this.deps.log("drill.end_rejected", { reason: "no caller turn since the code" });
          return {
            result:
              "Not yet: the caller hasn't refused to give you the code; they haven't even answered since you sent it. The drill continues. Wait for them, then ask for the code.",
            isError: true,
          };
        }
        // A real fraud caller doesn't give up at the first "no", and the
        // back-and-forth is the practice, so a refusal only ends the drill
        // after a few caller turns. "Stop" and safety never wait.
        const turns = s.codeSentAt ? (s.callerTurnsSinceCode ?? 0) : s.scamTurns;
        if (outcome === "refused" && turns < this.deps.settings.refusalTurns) {
          this.deps.log("drill.end_rejected", { reason: "pushing back first", turns });
          return {
            result:
              "Not yet: real fraud callers don't give up at the first no, and the caller is here to practise holding firm. Stay in character and carry on naturally from what you've just said: answer their challenge or objection, add a little urgency or reassurance, and ask for the code again. Then stop and wait for them.",
            isError: true,
          };
        }
        return { result: "Drill ended.", endScam: outcome };
      }
      case "send_scorecard": {
        if (s.coachCard) return { result: "The scorecard is already saved." };
        const flags = Array.isArray(input.red_flags) ? input.red_flags.map(String).slice(0, 3) : [];
        s.coachCard = {
          headline: String(input.headline ?? "").slice(0, 160),
          redFlags: flags.map((f) => f.slice(0, 120)),
          tip: String(input.tip ?? "").slice(0, 200),
        };
        await this.deps.store.save(s);
        return {
          result: s.browser
            ? "Scorecard saved. In one short sentence, tell them a link to it will appear on the Scam Gym page as soon as the call ends, then say goodbye and use end_call."
            : "Scorecard saved. In one short sentence, tell them it will arrive by text as soon as the call ends, then say goodbye and use end_call.",
        };
      }
      case "remember_name": {
        if (!this.deps.memory) return { result: "Scam Gym doesn't keep anything about callers between calls, so it can't remember their name. Tell them so." };
        if (s.forgotten) return { result: "They asked to be forgotten on this call, so nothing is kept, including their name. Tell them so." };
        const name = cleanName(input.name);
        if (!name) return { result: "That doesn't look like a first name, so nothing was kept. Don't try again unless they tell you their first name.", isError: true };
        s.newName = name;
        await this.deps.store.save(s);
        this.deps.log("memory.name_agreed");
        return { result: `Saved: next time Scam Gym will greet them as ${name}. Confirm it in a few words.` };
      }
      case "forget_me": {
        s.forgotten = true;
        s.memory = undefined;
        s.newName = undefined;
        await this.deps.store.save(s);
        if (!this.deps.memory) return { result: "Scam Gym doesn't keep anything about callers between calls. Tell them so." };
        try {
          await this.deps.memory.forget(s.callerNumber);
          this.deps.log("memory.forgotten");
          return { result: "Done: everything Scam Gym remembered about them is deleted, and this call won't be remembered. Confirm that in one short sentence." };
        } catch (err) {
          this.deps.log("memory.forget_failed", { error: String(err).slice(0, 200) });
          return {
            result:
              "This call won't be remembered, but deleting their earlier drills couldn't be confirmed just now. Tell them honestly, and that it will expire on its own, or they can ask again on their next call.",
          };
        }
      }
      case "end_call":
        return { result: "Hanging up.", hangUp: true };
      default:
        return { result: `Unknown tool ${use.name}`, isError: true };
    }
  }

  /** Hand the call from the scammer to the coach. */
  private async endScam(s: DrillState, outcome: DrillOutcome, turnId: number): Promise<void> {
    if (!this.isCurrent(turnId)) return;
    s.outcome = outcome;
    s.phase = "coach";
    s.coachTranscript = transcriptText(s);
    this.deps.log("drill.ended", { outcome, scamTurns: s.scamTurns, seconds: this.elapsed(s) });
    void this.report(s, { stage: "coach", outcome });

    const returning = Boolean(s.memory);
    const handover = handoverLine(outcome, returning, s.nameDenied ? undefined : s.memory?.name);
    s.messages = [
      { role: "user", content: "[The drill has just ended and you have taken over the call. Start the debrief.]" },
      { role: "assistant", content: handover },
      { role: "user", content: handoverNext(returning) },
    ];
    this.switchVoice(s, "coach");
    // The scripted handover plays while Claude writes the first debrief point.
    this.speak(handover + " ", false);
    s.transcript.push({ t: this.elapsed(s), who: "coach", text: handover });
    await this.deps.store.save(s);
    await this.runTurn(s, turnId);
  }

  /**
   * After the call: mark the transcript's moments, store the scorecard page,
   * and text the caller one message with the headline and the page's link.
   * If the page can't be made, the text carries the scorecard itself.
   */
  private async finishScorecard(s: DrillState): Promise<Analysis | undefined> {
    const outcome = s.outcome!;
    const locale = localeFor(s.callerNumber, s.region);
    const sc = (s.scenario ??= pickScenario(locale, this.deps.random, "bank"));
    const script = scamScript(locale, sc);
    const fallback = fallbackScorecard(outcome, script.fallbackFlags, script.fallbackTip);
    const drillLines = s.transcript.filter(
      (l): l is TranscriptLine & { who: "caller" | "scammer" } => l.who !== "coach",
    );
    let url: string | undefined;
    let analysis: Analysis | undefined;
    if (this.deps.saveScorecard && drillLines.length) {
      try {
        analysis = await analyseDrill(this.deps.llm, this.deps.settings.scammerModel, {
          outcome,
          context: script.analysis,
          transcript: drillLines.map((l) => `[${l.t.toFixed(1)}s] ${l.who}: ${this.hidden(s, l.text)}`).join("\n"),
          english: locale.region === "GB" ? "in British English" : "in American English",
        });
      } catch (err) {
        this.deps.log("scorecard.analysis_failed", { error: String(err).slice(0, 200) });
      }
      const now = this.deps.now();
      const record: ScorecardRecord = {
        v: 1,
        createdAt: now,
        expiresAt: now + this.deps.settings.scorecardDays * 86_400_000,
        region: locale.region,
        outcome,
        headline: capitalise(s.coachCard?.headline || analysis?.headline || fallback.headline),
        tip: s.coachCard?.tip || analysis?.tip || fallback.tip,
        safeHelp: locale.safeHelpWritten,
        rule: script.ruleWritten,
        check: script.checkWritten,
        seconds: Math.round((now - s.startedAt) / 1000),
        story: storyFor(locale, sc),
        moments: analysis?.moments ?? [],
        transcript: drillLines.map((l) => ({ t: l.t, who: l.who, text: this.hidden(s, l.text) })),
      };
      try {
        url = await this.deps.saveScorecard(record);
      } catch (err) {
        this.deps.log("scorecard.save_failed", { error: String(err).slice(0, 200) });
      }
      this.deps.log("scorecard.saved", { page: Boolean(url), moments: record.moments.length, scam: sc.type });
      if (url) await this.report(s, { scorecardUrl: url });
    }
    if (s.browser) {
      // The page shows the scorecard link (reported above); there's no phone to text.
      s.scorecardSent = Boolean(url);
      return analysis;
    }
    if (url) {
      const headline = s.coachCard?.headline || analysis?.headline || fallback.headline;
      const body = `Scam Gym scorecard: ${headline}\nSee your call, the red flags and tips: ${url}`;
      const res = await this.deps.sendSms(s.callerNumber, body);
      if (res.ok) s.scorecardSent = true;
      else this.deps.log("sms.failed", { kind: "scorecard", status: res.status, code: res.code, message: res.message });
      return analysis;
    }
    await this.sendScorecard(s, s.coachCard ?? fallback, `${script.ruleWritten} ${script.checkWritten}`);
    return analysis;
  }

  /** After the call: update the drill's playbook from this drill (lessons.ts). Never about this caller. */
  private async learnFrom(s: DrillState, analysis: Analysis | undefined): Promise<void> {
    const callerTurns = s.transcript.filter((l) => l.who === "caller").length;
    if (!this.deps.lessons || !s.scenario || !worthLearningFrom(s.outcome, callerTurns)) return;
    const scam = s.scenario.type;
    try {
      // Read again, so a drill that finished meanwhile isn't lost.
      const current = (await this.deps.lessons.read(scam)) ?? s.playbook;
      const updated = await learnFromDrill(this.deps.llm, this.deps.settings.scammerModel, {
        scam,
        current,
        outcome: s.outcome!,
        transcript: s.transcript
          .filter((l) => l.who !== "coach")
          .map((l) => `[${l.t.toFixed(1)}s] ${l.who}: ${this.hidden(s, l.text)}`)
          .join("\n"),
        moments: analysis?.moments ?? [],
        now: this.deps.now(),
      });
      await this.deps.lessons.write(scam, updated);
      this.deps.log("lessons.updated", { scam, drills: updated.drills, julie: updated.julie.length, sam: updated.sam.length });
    } catch (err) {
      this.deps.log("lessons.update_failed", { error: String(err).slice(0, 200) });
    }
  }

  /** Digits hidden, and the caller's remembered or agreed name too, for anything kept or shared after the call. */
  private hidden(s: DrillState, text: string): string {
    return withoutName(withoutName(redact(text), s.memory?.name), s.newName);
  }

  /** After the call: add this drill to what Scam Gym remembers, unless the caller asked us to forget them. */
  private async rememberDrill(s: DrillState, analysis: Analysis | undefined): Promise<void> {
    if (!this.deps.memory || s.forgotten || !s.outcome || !s.scenario) return;
    // A drill stopped before the caller said anything isn't worth remembering.
    if (!s.transcript.some((l) => l.who === "caller")) return;
    const entry = drillMemoryFrom(s.startedAt, s.scenario.type, s.outcome, analysis?.moments ?? []);
    try {
      await this.deps.memory.remember(s.callerNumber, addDrill(s.memory, entry, s.newName));
      this.deps.log("memory.remembered", { calls: (s.memory?.calls ?? 0) + 1, scam: entry.scam, outcome: entry.outcome, named: Boolean(s.newName ?? s.memory?.name) });
    } catch (err) {
      this.deps.log("memory.remember_failed", { error: String(err).slice(0, 200) });
    }
  }

  private async sendScorecard(s: DrillState, card: Scorecard, rule: string): Promise<boolean> {
    const lines = [`Scam Gym scorecard: ${card.headline}`];
    if (card.redFlags.length) lines.push(`Red flags: ${card.redFlags.join("; ")}`);
    if (card.tip) lines.push(`Tip: ${card.tip}`);
    lines.push(rule);
    const body = lines.join("\n").slice(0, 640);
    const res = await this.deps.sendSms(s.callerNumber, body);
    if (res.ok) s.scorecardSent = true;
    else this.deps.log("sms.failed", { kind: "scorecard", status: res.status, code: res.code, message: res.message });
    await this.deps.store.save(s);
    return res.ok;
  }
}

/** The story card on the scorecard page. */
function storyFor(l: Locale, sc: Scenario): ScorecardStory {
  const season = sc.when?.season?.name;
  switch (sc.type) {
    case "parcel":
      return { scam: "parcel", parcelWord: l.parcelWord, shop: sc.shop, fee: sc.fee.written, feeName: sc.fee.name, feeWhy: sc.fee.why, season };
    case "tech":
      return { scam: "tech", provider: l.techProvider, service: l.techService, problem: sc.problem.written, season };
    default:
      return {
        scam: "bank",
        testCharge: l.testChargeWritten,
        testMerchant: sc.testMerchant,
        amount: sc.charge.written,
        merchant: sc.charge.merchant,
        item: sc.charge.item,
        season,
      };
  }
}

interface Scorecard {
  headline: string;
  redFlags: string[];
  tip: string;
}

function fallbackScorecard(outcome: DrillOutcome, redFlags: string[], tip: string): Scorecard {
  const headline: Record<DrillOutcome, string> = {
    gave_code: "the scammer got your code this time. Practice makes perfect.",
    refused: "you spotted the scam and kept your code safe. Well done!",
    stopped: "drill stopped early. Come back and try again any time.",
    timed_out: "you kept the scammer talking without giving the code away.",
    hung_up: "you hung up on the scammer. That's exactly the right move!",
  };
  return {
    headline: headline[outcome],
    redFlags,
    tip,
  };
}

function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function transcriptText(s: DrillState): string {
  return s.transcript.map((l) => `[${l.t.toFixed(1)}s] ${l.who}: ${redact(l.text)}`).join("\n");
}

/**
 * Roughly how fast a voice at speed 1.0 speaks, in characters a second,
 * pauses included. Sam's goodbye on a live call (19 Dec) came out at about
 * 16 to 18; Julie's voice at speed 0.9 is then about 14.4.
 */
const SPOKEN_CHARS_PER_SECOND = 16;
/** How long to wait after the estimated end of the goodbye before hanging up. */
export const HANGUP_TAIL_MS = 600;
/** The longest wait for a goodbye to finish, in case the estimate runs away. */
export const MAX_HANGUP_DELAY_MS = 30_000;
/** Roughly how long text-to-speech takes to start speaking new text. */
const TTS_START_MS = 400;
/** Roughly how long a text takes to reach a phone. */
const SMS_LEAD_MS = 1500;

/**
 * The speed in an ElevenLabs voice setting ("ID-model-speed_stability_similarity"),
 * or 1 for a voice without one.
 */
export function voiceSpeed(voice: string): number {
  const speed = Number(voice.split("-")[2]?.split("_")[0]);
  return Number.isFinite(speed) && speed >= 0.7 && speed <= 1.2 ? speed : 1;
}
