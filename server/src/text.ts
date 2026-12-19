// Text helpers for spoken input: turning "four eight double two" into digits,
// spotting a read-out code, and redacting digit runs from logs.

const DIGIT_WORDS: Record<string, string> = {
  zero: "0",
  oh: "0",
  o: "0",
  nought: "0",
  nil: "0",
  one: "1",
  won: "1",
  two: "2",
  to: "2",
  too: "2",
  three: "3",
  four: "4",
  for: "4",
  five: "5",
  six: "6",
  seven: "7",
  eight: "8",
  ate: "8",
  nine: "9",
};

// "For", "to", "too", "won", "ate" and "o" are only read as digits when they sit
// in a run of other digits, so "I want to go" doesn't turn into a 2.
const AMBIGUOUS = new Set(["oh", "o", "for", "to", "too", "won", "ate", "nil"]);

/**
 * Pull every digit the caller spoke, in order, as one string. Handles numerals
 * ("482 913"), number words ("four eight two"), "double"/"treble" and
 * homophones inside a run of digits.
 */
export function spokenDigits(text: string): string {
  const tokens = text.toLowerCase().match(/[a-z]+|\d+/g) ?? [];
  const out: string[] = [];
  let repeat = 1;
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (/^\d+$/.test(t)) {
      // "double 4" -> "44"; a plain numeral passes through.
      out.push(t[0].repeat(repeat) + t.slice(1));
      repeat = 1;
      continue;
    }
    if (t === "double") {
      repeat = 2;
      continue;
    }
    if (t === "treble" || t === "triple") {
      repeat = 3;
      continue;
    }
    const digit = DIGIT_WORDS[t];
    if (digit === undefined) {
      repeat = 1;
      continue;
    }
    if (AMBIGUOUS.has(t)) {
      const prev = tokens[i - 1];
      const next = tokens[i + 1];
      const isDigitish = (w: string | undefined) =>
        w !== undefined && (/^\d+$/.test(w) || (DIGIT_WORDS[w] !== undefined && !AMBIGUOUS.has(w)) || w === "double");
      if (!isDigitish(prev) && !isDigitish(next)) {
        repeat = 1;
        continue;
      }
    }
    out.push(digit.repeat(repeat));
    repeat = 1;
  }
  return out.join("");
}

/**
 * True when the caller has read out the code, or enough of it (any run of
 * four or more of its digits in order) that a real scammer would be most of
 * the way there.
 */
export function readOutCode(spoken: string, code: string, minRun = 4): boolean {
  if (!code) return false;
  if (spoken.includes(code)) return true;
  for (let start = 0; start + minRun <= code.length; start++) {
    if (spoken.includes(code.slice(start, start + minRun))) return true;
  }
  return false;
}

const DIGIT_WORD = "(?:zero|oh|one|two|three|four|five|six|seven|eight|nine|double|triple)";
const SPOKEN_DIGITS = new RegExp(`\\b${DIGIT_WORD}(?:[\\s,-]+${DIGIT_WORD}){2,}\\b`, "gi");

/**
 * Replace runs of digits, written ("739 412") or spoken ("seven three
 * nine"), so logs and scorecards never hold codes or numbers.
 */
export function redact(text: string): string {
  return text.replace(/\d[\d\s-]{2,}\d/g, "[digits]").replace(SPOKEN_DIGITS, "[digits]");
}

export function generateCode(): string {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return String(100000 + (buf[0] % 900000));
}
