// Which numbers the "Call me" trigger and /test-sms may dial. A country
// prefix alone isn't enough: "+1" also covers about twenty Caribbean and
// Atlantic countries (Jamaica 876, the Dominican Republic 809 and others)
// whose numbers are the classic toll-fraud and traffic-pumping route, and
// "+44" covers premium-rate and personal numbers. So within +1 we only ring
// US and Canadian numbers, and within +44 only mobiles and ordinary
// landlines. Any other prefix in ALLOWED_DIAL_PREFIXES is taken as it is.

/** +1 area codes that aren't the US or Canada (NANP countries and US territories). */
const NANP_ELSEWHERE = new Set([
  "242", "246", "264", "268", "284", "340", "345", "441", "473", "649", "658", "664", "670", "671",
  "684", "721", "758", "767", "784", "787", "809", "829", "849", "868", "869", "876", "939",
]);

/** +1 area codes that aren't a person's phone: toll-free, premium-rate, personal and government services. */
const NANP_SPECIAL = /^(?:8(?:00|33|44|55|66|77|88)|900|500|52\d|533|544|566|577|588|600|622|700|710)$/;

export function isDiallable(to: string): boolean {
  if (to.startsWith("+1")) {
    const m = /^\+1([2-9]\d\d)([2-9]\d\d)\d{4}$/.exec(to);
    if (!m) return false;
    const area = m[1];
    if (area[1] === "1" && area[2] === "1") return false; // N11 service codes
    return !NANP_ELSEWHERE.has(area) && !NANP_SPECIAL.test(area);
  }
  if (to.startsWith("+44")) {
    // Mobiles 071-075 and 077-079 (not 070 personal or 076 pager numbers),
    // landlines 01 and 02, and 03 (charged like a landline). Never 08 or 09.
    return /^\+44(?:7[1-57-9]\d{8}|[12]\d{8,9}|3\d{9})$/.test(to);
  }
  return true;
}
