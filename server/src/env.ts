// Bindings and settings. Secrets are set with `wrangler secret put` (or the
// Cloudflare dashboard) and never committed; plain settings live in
// wrangler.jsonc under "vars". For local development, copy .dev.vars.example
// to .dev.vars.

export interface Env {
  CALL_SESSION: DurableObjectNamespace;
  CALL_LIMITER: DurableObjectNamespace;
  SCORECARDS: DurableObjectNamespace;
  CALL_WATCH: DurableObjectNamespace;
  CALLER_MEMORY: DurableObjectNamespace;
  LESSONS: DurableObjectNamespace;

  // Secrets
  ANTHROPIC_API_KEY: string;
  TWILIO_ACCOUNT_SID: string;
  TWILIO_AUTH_TOKEN: string;
  /** Judges' access codes for "Call me", comma-separated. Unset = the gate is shut. */
  ACCESS_CODES?: string;
  /** Codes for the maintainer's own testing: no per-number or per-browser limit (secret). */
  TESTER_CODES?: string;
  /** Secret for the keyed hash that names each caller's memory. Unset = Scam Gym remembers nobody. */
  CALLER_MEMORY_KEY?: string;
  /**
   * API key (SK...) and its secret, in the same Twilio account as TWILIO_ACCOUNT_SID. Signs the
   * access tokens for drills from the browser, and is used for Twilio Conversation Memory
   * (otherwise the account SID and auth token are used there).
   */
  TWILIO_API_KEY_SID?: string;
  TWILIO_API_KEY_SECRET?: string;

  // Settings (wrangler.jsonc "vars")
  TWILIO_PHONE_NUMBER: string;
  /** Messaging Service whose alphanumeric sender texts non-US numbers. */
  TWILIO_MESSAGING_SERVICE_SID?: string;
  /** TwiML App (AP...) for drills from the browser; its Voice URL is /twiml. Unset = browser drills off. */
  TWILIO_TWIML_APP_SID?: string;
  CLAUDE_MODEL?: string;
  SCAMMER_MODEL?: string;
  FILLER_AFTER_MS?: string;
  /** Public origin of this Worker, for scorecard links. */
  PUBLIC_BASE_URL?: string;
  SCORECARD_DAYS?: string;
  CLAUDE_EFFORT?: string;
  SCAMMER_VOICE?: string;
  COACH_VOICE?: string;
  SCAMMER_VOICE_US?: string;
  COACH_VOICE_US?: string;
  TTS_PROVIDER?: string;
  TRANSCRIPTION_PROVIDER?: string;
  SPEECH_MODEL?: string;
  TURN_DETECTION?: string;
  TURN_EOT_THRESHOLD?: string;
  SPEECH_TIMEOUT_MS?: string;
  MAX_CALL_SECONDS?: string;
  MAX_SCAM_TURNS?: string;
  /** Caller turns Julie must keep pushing for before a refusal can end the drill. */
  REFUSAL_TURNS?: string;
  /** Longest the code text waits for Julie to finish saying she's sending it (0 = never waits). */
  MAX_CODE_DELAY_MS?: string;
  ALLOWED_DIAL_PREFIXES?: string;
  CALLS_PER_NUMBER_PER_DAY?: string;
  CALLS_PER_DAY?: string;
  /** Wrong access codes allowed from one visitor a day. */
  WRONG_CODES_PER_DAY?: string;
  ALLOWED_ORIGINS?: string;
  VALIDATE_TWILIO_SIGNATURES?: string;
  /** Days a caller's memory is kept after their latest drill. */
  MEMORY_DAYS?: string;
  /** "on" lets each drill's playbook learn from every call (lessons.ts). */
  LEARNING?: string;
  /** Twilio Conversation Memory store (mem_store_...). Unset = only Scam Gym's own store is used. */
  TWILIO_MEMORY_STORE_ID?: string;

  // Test-only overrides: point the Worker at local mock servers.
  ANTHROPIC_BASE_URL?: string;
  TWILIO_API_BASE?: string;
  TWILIO_MEMORY_BASE?: string;
}

export interface Settings {
  /** Claude model for the coach. */
  model: string;
  /** Claude model for the scammer, whose replies must start fastest. */
  scammerModel: string;
  /** Say a short filler if the scammer's reply hasn't started after this long (0 = never). */
  fillerAfterMs: number;
  /** Days a scorecard page lives before it deletes itself. */
  scorecardDays: number;
  effort: "low" | "medium" | "high";
  /** Voices for UK drills (and any non-US number). */
  scammerVoice: string;
  coachVoice: string;
  /** Voices for US (+1) drills. */
  scammerVoiceUs: string;
  coachVoiceUs: string;
  ttsProvider: string;
  transcriptionProvider: string;
  speechModel: string;
  turnDetection: boolean;
  /** Turn detection tuning; undefined keeps Twilio's defaults. */
  eotThreshold?: number;
  speechTimeoutMs?: number;
  maxCallSeconds: number;
  maxScamTurns: number;
  /**
   * Caller turns (counted from the code text, or from the start if no code
   * was sent) before Julie may end the drill as "refused", so she pushes back
   * a few times instead of giving up at the first "no". "Stop" is never held.
   */
  refusalTurns: number;
  /** Longest the code text is held back until Julie has said she's sending it (0 = never). */
  maxCodeDelayMs: number;
  /** Days a caller's memory is kept after their latest drill. */
  memoryDays: number;
}

function int(value: string | undefined, fallback: number): number {
  const n = Number.parseInt(value ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function inRange(value: string | undefined, min: number, max: number): number | undefined {
  const n = Number(value);
  return value && Number.isFinite(n) && n >= min && n <= max ? n : undefined;
}

function nonNegativeInt(value: string | undefined, fallback: number): number {
  const n = Number.parseInt(value ?? "", 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

export function settings(env: Env): Settings {
  const effort = env.CLAUDE_EFFORT === "medium" || env.CLAUDE_EFFORT === "high" ? env.CLAUDE_EFFORT : "low";
  return {
    model: env.CLAUDE_MODEL || "claude-sonnet-5-5",
    scammerModel: env.SCAMMER_MODEL || env.CLAUDE_MODEL || "claude-sonnet-5-5",
    fillerAfterMs: nonNegativeInt(env.FILLER_AFTER_MS, 0),
    scorecardDays: int(env.SCORECARD_DAYS, 30),
    effort,
    // ElevenLabs voices in Twilio's "ID-model-speed_stability_similarity" form. The
    // coach defaults are Twilio's default voices for en-GB and en-US, so the
    // call always has a working voice even if the scammer's voice is rejected
    // (Twilio then keeps the previous voice).
    scammerVoice: env.SCAMMER_VOICE || "ZF6FPAbjXT4488VcRRnw-flash_v2_5-0.9_0.4_0.8",
    coachVoice: env.COACH_VOICE || "Fahco4VZzobUeiPqni1S-flash_v2_5-1.0_0.5_0.8",
    scammerVoiceUs: env.SCAMMER_VOICE_US || "21m00Tcm4TlvDq8ikWAM-flash_v2_5-0.9_0.4_0.8",
    coachVoiceUs: env.COACH_VOICE_US || "UgBBYS2sOqTuMpoF3BR0-flash_v2_5-1.0_0.5_0.8",
    ttsProvider: env.TTS_PROVIDER || "ElevenLabs",
    transcriptionProvider: env.TRANSCRIPTION_PROVIDER || "Deepgram",
    speechModel: env.SPEECH_MODEL || "nova-3-general",
    turnDetection: (env.TURN_DETECTION ?? "true") !== "false",
    eotThreshold: inRange(env.TURN_EOT_THRESHOLD, 0.5, 0.9),
    // Must stay at least 300 ms above Twilio's turnMinSilence (300 ms by default).
    speechTimeoutMs: inRange(env.SPEECH_TIMEOUT_MS, 600, 5000),
    maxCallSeconds: int(env.MAX_CALL_SECONDS, 600),
    maxScamTurns: int(env.MAX_SCAM_TURNS, 14),
    refusalTurns: int(env.REFUSAL_TURNS, 3),
    maxCodeDelayMs: nonNegativeInt(env.MAX_CODE_DELAY_MS, 12000),
    memoryDays: int(env.MEMORY_DAYS, 90),
  };
}

export function voiceFor(s: Settings, region: "GB" | "US", role: "scammer" | "coach"): string {
  if (region === "US") return role === "scammer" ? s.scammerVoiceUs : s.coachVoiceUs;
  return role === "scammer" ? s.scammerVoice : s.coachVoice;
}
