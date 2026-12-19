// Drills from the browser (Twilio Voice JavaScript SDK). A judge without a
// US or UK phone, or who'd rather not give a number, clicks "Call from this
// browser": the page asks POST /browser-call for a short-lived Twilio access
// token, the Voice SDK places a call to our TwiML App, and Twilio asks /twiml
// what to do, exactly as for a phone call. Julie and Sam can't tell the
// difference; the practice code and the scorecard link appear on the page
// instead of arriving by text.
//
// Each token carries a one-off client identity, web_<browser id>_<nonce>:
//   - the browser id is a random ID the page keeps in the browser's local
//     storage, so Scam Gym can recognise a returning browser (as it
//     recognises a returning phone number) and ration drills per browser;
//   - the nonce is made by the server, so each token starts one drill only,
//     and names the drill's watch, so the page can follow it live.

import type { Region } from "./locale";

/** A browser's ID: 32 hex characters, made by the page with crypto.getRandomValues. */
const BROWSER_ID = /^[0-9a-f]{32}$/;
// "webt_" marks a tester's drill. The identity is signed into the access token
// by us, and Twilio's signed webhook reports it back, so it can't be forged.
const IDENTITY = /^web(t?)_([0-9a-f]{32})_([0-9a-f]{16})$/;

export function isBrowserId(value: unknown): value is string {
  return typeof value === "string" && BROWSER_ID.test(value);
}

export function newBrowserId(): string {
  return hex(16);
}

/** A one-off client identity for one browser drill. */
export function newBrowserIdentity(browserId: string, tester = false): { identity: string; nonce: string } {
  if (!isBrowserId(browserId)) throw new Error("bad browser id");
  const nonce = hex(8);
  return { identity: `web${tester ? "t" : ""}_${browserId}_${nonce}`, nonce };
}

/** Reads a Twilio "From" such as client:web_<id>_<nonce>; undefined unless it's one of ours. */
export function parseBrowserCaller(from: string): { browserId: string; nonce: string; tester: boolean } | undefined {
  const m = IDENTITY.exec(from.startsWith("client:") ? from.slice(7) : "");
  return m ? { browserId: m[2], nonce: m[3], tester: m[1] === "t" } : undefined;
}

/** How a browser caller is known to the limiter and to caller memory, in place of a phone number. */
export function browserCallerKey(browserId: string): string {
  return `browser:${browserId}`;
}

export function isBrowserCallerKey(caller: string): boolean {
  return /^browser:[0-9a-f]{32}$/.test(caller);
}

/** The watch a browser drill reports to (the page has a token for it before the call exists). */
export function browserWatchId(nonce: string): string {
  return `web_${nonce}`;
}

/** The drill's country, chosen on the page (a browser has no number to tell us). UK unless "US". */
export function browserRegion(value: unknown): Region {
  return value === "US" ? "US" : "GB";
}

function hex(bytes: number): string {
  return [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
}
