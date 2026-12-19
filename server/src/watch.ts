// Live progress of one "Call me" drill, for the web page that started it.
//
// The page that placed the call gets a signed watch token and polls
// GET /watch?w=<token>. Twilio's call status callbacks and the drill engine
// both report into one small Durable Object per call (named by CallSid),
// which deletes itself an hour or two later. It never holds the caller's
// number or what anyone said: only the drill's stage, the practice code text
// (so a tester whose texts don't arrive can still play) and the scorecard link.

/** Where the drill has got to, in order. "missed" means the call never connected. */
export type WatchStage = "calling" | "ringing" | "answered" | "scam" | "code" | "coach" | "ended" | "missed";

const RANK: Record<WatchStage, number> = {
  calling: 0,
  ringing: 1,
  answered: 2,
  scam: 3,
  code: 4,
  coach: 5,
  ended: 6,
  missed: 6,
};

export interface WatchStatus {
  stage: WatchStage;
  /** Which drill: bank, parcel or tech. */
  scam?: string;
  /** The practice code text, as texted to the caller. */
  codeText?: string;
  /** Whether Twilio accepted that text. */
  codeTextSent?: boolean;
  /** How the drill ended: read_code, refused, hung_up or stopped. */
  outcome?: string;
  /** The private scorecard page, once it's saved. */
  scorecardUrl?: string;
  /** Why the call didn't connect: busy, no-answer, failed or canceled. */
  missed?: string;
  updatedAt: number;
}

export type WatchUpdate = Partial<Omit<WatchStatus, "updatedAt">>;

/** How long a watch lives after the call is placed. */
export const WATCH_TTL_MS = 2 * 60 * 60 * 1000;

/** Merges an update into a status. The stage only ever moves forward. */
export function mergeWatch(current: WatchStatus | undefined, update: WatchUpdate, now: number): WatchStatus {
  const base: WatchStatus = current ?? { stage: "calling", updatedAt: now };
  const next: WatchStatus = { ...base };
  for (const [k, v] of Object.entries(update) as [keyof WatchUpdate, unknown][]) {
    if (k !== "stage" && v !== undefined) (next as unknown as Record<string, unknown>)[k] = v;
  }
  if (update.stage) {
    // A late "no-answer" can't undo a call that connected, and nothing moves a finished call back.
    const missedAfterAnswer = update.stage === "missed" && RANK[base.stage] >= RANK.answered;
    if (!missedAfterAnswer && RANK[update.stage] > RANK[base.stage]) next.stage = update.stage;
  }
  next.updatedAt = now;
  return next;
}

/** Twilio's CallStatus values mapped to our stages. */
export function stageForCallStatus(status: string): WatchUpdate | undefined {
  switch (status) {
    case "ringing":
      return { stage: "ringing" };
    case "in-progress":
      return { stage: "answered" };
    case "completed":
      return { stage: "ended" };
    case "busy":
    case "no-answer":
    case "failed":
    case "canceled":
      return { stage: "missed", missed: status };
    default:
      return undefined;
  }
}
