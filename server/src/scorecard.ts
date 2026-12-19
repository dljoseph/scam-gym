// The scorecard page: one private web page per drill, linked from the
// end-of-call text. The link's id is 128 random bits, so it can't be guessed;
// there is no login. The record holds no phone number, and digits in the
// transcript are redacted. Each record deletes itself (see scorecard-store.ts).

import type { Moment } from "./analysis";
import type { Region, ScamType } from "./locale";
import type { DrillOutcome } from "./prompts";

export interface ScorecardRecord {
  v: 1;
  createdAt: number;
  expiresAt: number;
  region: Region;
  outcome: DrillOutcome;
  headline: string;
  tip: string;
  safeHelp: string;
  /** The drill's rule to remember and what to do instead (bank wording if missing, from before PR 11). */
  rule?: string;
  check?: string;
  seconds: number;
  story?: ScorecardStory;
  moments: Moment[];
  /** The drill itself (scammer and caller), redacted. */
  transcript: { t: number; who: "caller" | "scammer"; text: string }[];
}

/** The story Sophie told, for the page's story card. Records without `scam` are bank drills. */
export type ScorecardStory =
  | { scam?: "bank"; testCharge: string; testMerchant: string; amount: string; merchant: string; item: string; season?: string }
  | { scam: "parcel"; parcelWord: string; shop: string; fee: string; feeName: string; feeWhy: string; season?: string }
  | { scam: "tech"; provider: string; service: string; problem: string; season?: string };

const BANK_RULE = "A real bank will never ask you to read out a code from a text message.";
const BANK_CHECK = "If you're in any doubt, hang up and call the number on the back of your card, ideally from a different phone.";

function storyHtml(story: ScorecardStory): string {
  const season = story.season ? ` And she used the time of year: ${esc(story.season)}.` : "";
  switch (story.scam) {
    case "parcel":
      return `<p>She said she was from <strong>"the delivery team"</strong>, and never named a company. She claimed your ${esc(story.parcelWord)} from <strong>${esc(story.shop)}</strong> was held up by an unpaid <strong>${esc(story.fee)} ${esc(story.feeName)}</strong>, because ${esc(story.feeWhy)}, and that a code texted to you would approve the fee from the card you used for the order.${season}</p>
  <p class="small">None of it was real. ${esc(story.shop)} had nothing to do with it: scammers name familiar shops because most people are expecting a delivery. In a real scam, that code approves a payment far bigger than the fee, or adds your card to the scammer's phone.</p>`;
    case "tech":
      return `<p>She said she was from <strong>"the technical support team at ${esc(story.provider)}"</strong>, and never said which. She claimed <strong>${esc(story.problem)}</strong>, and that your ${esc(story.service)} would be cut off within the hour unless you read out a code so she could connect remotely and fix it.${season}</p>
  <p class="small">None of it was real. In a real scam, a remote access code, or an app you're talked into installing, hands a stranger control of your computer, and often your online banking.</p>`;
    default:
      return `<p>She said she was from <strong>"the fraud prevention team at your bank"</strong>, and never said which bank. She claimed there had been a <strong>${esc(story.testCharge)} test charge at ${esc(story.testMerchant)}</strong>, then a <strong>${esc(story.amount)} payment at ${esc(story.merchant)}</strong> for ${esc(story.item)}, now on hold.${season}</p>
  <p class="small">None of it was real. ${esc(story.merchant)} and ${esc(story.testMerchant)} had nothing to do with it: scammers name familiar shops because it makes the story believable.</p>`;
  }
}

/** 22 URL-safe characters: 128 bits from the platform's CSPRNG. */
export function newScorecardId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function isScorecardId(id: string): boolean {
  return /^[A-Za-z0-9_-]{22}$/.test(id);
}

const OUTCOMES: Record<DrillOutcome, { label: string; tone: "win" | "loss" | "neutral" }> = {
  refused: { label: "You beat the scammer", tone: "win" },
  hung_up: { label: "You hung up on the scammer", tone: "win" },
  gave_code: { label: "The scammer got the code", tone: "loss" },
  timed_out: { label: "You held out", tone: "neutral" },
  stopped: { label: "Drill stopped", tone: "neutral" },
};

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function longDate(ms: number, region: Region): string {
  return new Intl.DateTimeFormat(region === "GB" ? "en-GB" : "en-US", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: region === "GB" ? "Europe/London" : "America/New_York",
  }).format(ms);
}

const ICON_FLAG = `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 2v16M4 3h10l-2 3.5L14 10H4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
const ICON_TICK = `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10.5l4 4 8-9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

function momentHtml(m: Moment): string {
  const good = m.kind === "good_move";
  return `<li class="moment ${good ? "good" : "flag"}">
  <span class="mi">${good ? ICON_TICK : ICON_FLAG}</span>
  <div><p class="mt"><span class="mk">${good ? "Good move" : "Red flag"}</span> ${esc(m.title)}</p>${m.why ? `<p class="mw">${esc(m.why)}</p>` : ""}</div>
</li>`;
}

export function renderScorecardPage(r: ScorecardRecord, homeUrl?: string): string {
  const outcome = OUTCOMES[r.outcome];
  const flags = r.moments.filter((m) => m.kind === "red_flag").length;
  const goods = r.moments.filter((m) => m.kind === "good_move").length;

  // Each moment goes after the last transcript line at or before its time.
  const pending = [...r.moments].sort((a, b) => a.t - b.t);
  const rows: string[] = [];
  const takeUpTo = (t: number) => {
    while (pending.length && pending[0].t <= t) rows.push(momentHtml(pending.shift()!));
  };
  r.transcript.forEach((line, i) => {
    const next = r.transcript[i + 1];
    rows.push(`<li class="line ${line.who}">
  <span class="ts">${clock(line.t)}</span>
  <div class="bubble"><span class="who">${line.who === "scammer" ? "Sophie, the scammer" : "You"}</span>${esc(line.text)}</div>
</li>`);
    takeUpTo(next ? next.t - 0.001 : Number.POSITIVE_INFINITY);
  });
  takeUpTo(Number.POSITIVE_INFINITY);

  const story = r.story
    ? `<section class="card story">
  <h2>The story Sophie told</h2>
  ${storyHtml(r.story)}
</section>`
    : "";

  return `<!DOCTYPE html>
<html lang="${r.region === "GB" ? "en-GB" : "en-US"}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<title>Your Scam Gym scorecard</title>
<style>${CSS}</style>
</head>
<body>
<main>
  <header class="hero ${outcome.tone}">
    <span class="badge">Scam Gym · Scorecard</span>
    <h1>${esc(outcome.label)}</h1>
    ${r.headline ? `<p class="lede">${esc(r.headline)}</p>` : ""}
    <dl class="stats">
      <div><dt>Call length</dt><dd>${clock(r.seconds)}</dd></div>
      <div><dt>Red flags</dt><dd>${flags}</dd></div>
      <div><dt>Good moves</dt><dd>${goods}</dd></div>
      <div><dt>Date</dt><dd>${esc(longDate(r.createdAt, r.region))}</dd></div>
    </dl>
  </header>

  ${story}

  <section class="card">
    <h2>Your call, moment by moment</h2>
    <p class="small">The drill as it happened, with the red flags and your good moves marked. Numbers are hidden.</p>
    <ol class="timeline">
${rows.join("\n")}
    </ol>
  </section>

  <section class="card remember">
    <h2>Remember</h2>
    ${r.tip ? `<p class="tip">${esc(r.tip)}</p>` : ""}
    <p><strong>${esc(r.rule ?? BANK_RULE)}</strong> ${esc(r.check ?? BANK_CHECK)}</p>
    <p>${esc(r.safeHelp)}</p>
  </section>

  <footer>
    <p>Everything in this call was fictional practice. Only people with this link can see this page, and it deletes itself on ${esc(longDate(r.expiresAt, r.region))}.</p>
    ${homeUrl ? `<p><a class="button" href="${esc(homeUrl)}">Try another drill</a></p>` : ""}
  </footer>
</main>
</body>
</html>`;
}

export function renderMissingPage(homeUrl?: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Scorecard not found · Scam Gym</title>
<style>${CSS}</style>
</head>
<body>
<main>
  <header class="hero neutral">
    <span class="badge">Scam Gym · Scorecard</span>
    <h1>This scorecard has gone</h1>
    <p class="lede">Scorecards delete themselves 30 days after the call, or the link may be incomplete.</p>
    ${homeUrl ? `<p><a class="button" href="${esc(homeUrl)}">Try a new drill</a></p>` : ""}
  </header>
</main>
</body>
</html>`;
}

const CSS = `
:root { --navy:#0b1530; --navy2:#121f45; --navy3:#18285a; --red:#f22f46; --teal:#2de2c4; --amber:#ffc24b; --ink:#e9edf7; --muted:#a9b3cc; --line:rgba(255,255,255,.08); }
* { box-sizing: border-box; }
body { margin:0; min-height:100vh; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; background: radial-gradient(1200px 600px at 80% -10%, #1d2d63 0%, var(--navy) 60%) fixed, var(--navy); color: var(--ink); line-height: 1.55; -webkit-font-smoothing: antialiased; }
main { max-width: 760px; margin: 0 auto; padding: 40px 20px 64px; }
.badge { display:inline-block; font-size:.75rem; font-weight:600; letter-spacing:.08em; text-transform:uppercase; color: var(--teal); border:1px solid rgba(45,226,196,.4); padding:4px 10px; border-radius:999px; }
.hero { padding: 8px 0 8px; }
.hero h1 { font-size: clamp(2.1rem, 6vw, 3.4rem); line-height:1.05; margin: 18px 0 10px; letter-spacing:-.02em; }
.hero.win h1 { color: var(--teal); }
.hero.loss h1 { color: var(--red); }
.hero.neutral h1 { color: var(--amber); }
.lede { font-size: 1.2rem; margin: 0 0 8px; max-width: 46ch; }
.stats { display:grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin: 26px 0 0; }
.stats div { background: var(--navy2); border:1px solid var(--line); border-radius: 12px; padding: 12px 14px; }
.stats dt { font-size:.75rem; text-transform:uppercase; letter-spacing:.06em; color: var(--muted); }
.stats dd { margin: 2px 0 0; font-size: 1.25rem; font-weight: 700; font-variant-numeric: tabular-nums; }
.card { background: var(--navy2); border: 1px solid var(--line); border-radius: 16px; padding: 22px 24px; margin-top: 22px; }
h2 { font-size: 1.1rem; margin: 0 0 10px; }
p { margin: 0 0 10px; }
.small { color: var(--muted); font-size: .92rem; }
strong { color: #fff; }
.timeline { list-style:none; margin: 18px 0 0; padding: 0; position: relative; }
.timeline::before { content:""; position:absolute; left: 22px; top: 6px; bottom: 6px; width: 2px; background: var(--line); }
.line { display:grid; grid-template-columns: 46px 1fr; gap: 12px; margin: 0 0 12px; position: relative; }
.ts { font-size:.75rem; color: var(--muted); font-variant-numeric: tabular-nums; text-align:center; background: var(--navy2); padding-top: 10px; position: relative; z-index: 1; }
.bubble { border-radius: 12px; padding: 10px 14px; background: var(--navy3); border: 1px solid var(--line); }
.line.scammer .bubble { border-left: 3px solid var(--red); }
.line.caller .bubble { border-left: 3px solid var(--teal); background: rgba(45,226,196,.07); }
.who { display:block; font-size:.72rem; font-weight:700; text-transform:uppercase; letter-spacing:.06em; color: var(--muted); margin-bottom: 2px; }
.moment { display:grid; grid-template-columns: 46px 1fr; gap: 12px; margin: -2px 0 14px; position: relative; }
.mi { width: 30px; height: 30px; border-radius: 999px; display:grid; place-items:center; margin: 4px auto 0; position: relative; z-index: 1; }
.mi svg { width: 16px; height: 16px; }
.moment.flag .mi { background: var(--red); color: #fff; }
.moment.good .mi { background: var(--teal); color: var(--navy); }
.moment > div { border-radius: 12px; padding: 10px 14px; }
.moment.flag > div { background: rgba(242,47,70,.12); border: 1px solid rgba(242,47,70,.35); }
.moment.good > div { background: rgba(45,226,196,.10); border: 1px solid rgba(45,226,196,.35); }
.mt { margin: 0; font-weight: 700; }
.mk { font-size:.72rem; text-transform:uppercase; letter-spacing:.06em; margin-right: 6px; }
.moment.flag .mk { color: #ff8a98; }
.moment.good .mk { color: var(--teal); }
.mw { margin: 2px 0 0; color: var(--ink); font-size: .95rem; }
.remember .tip { font-size: 1.1rem; font-weight: 600; color: var(--teal); }
footer { margin-top: 28px; color: var(--muted); font-size: .9rem; }
a { color: var(--teal); }
.button { display:inline-block; margin-top: 6px; font-weight: 600; background: var(--red); color:#fff; text-decoration:none; border-radius: 10px; padding: 11px 18px; }
@media (max-width: 560px) { .stats { grid-template-columns: repeat(2, 1fr); } .card { padding: 18px; } }
`;
