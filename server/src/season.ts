// What time of year it is, so the scammer can mention it the way real callers
// do ("we see a lot of this in the run-up to Christmas"). Scammers lean on
// busy shopping seasons, and the coach can point that out.

import type { Region } from "./locale";

export interface TimeOfYear {
  /** Today's date as the caller would say it, e.g. "Saturday 19 December". */
  today: string;
  /** The season, for the prompts, or undefined at a quiet time of year. */
  season?: { name: string; detail: string; example: string };
}

const TIME_ZONE: Record<Region, string> = { GB: "Europe/London", US: "America/New_York" };

/** Black Friday: the day after the fourth Thursday of November. */
function blackFriday(year: number): number {
  const nov1 = new Date(Date.UTC(year, 10, 1)).getUTCDay(); // 0 = Sunday
  const firstThursday = 1 + ((4 - nov1 + 7) % 7);
  return firstThursday + 21 + 1;
}

export function timeOfYear(region: Region, at: Date): TimeOfYear {
  const zone = TIME_ZONE[region];
  const today = new Intl.DateTimeFormat(region === "GB" ? "en-GB" : "en-US", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: zone,
  }).format(at);
  const parts = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "numeric", day: "numeric", timeZone: zone })
    .formatToParts(at)
    .reduce<Record<string, number>>((acc, p) => (p.type === "literal" ? acc : { ...acc, [p.type]: Number(p.value) }), {});
  const { year, month, day } = parts;
  const uk = region === "GB";

  const bf = blackFriday(year);
  if (month === 11 && day >= bf - 7 && day <= bf + 3) {
    return {
      today,
      season: {
        name: "Black Friday and Cyber Monday",
        detail: "It's Black Friday and Cyber Monday week, when lots of people are buying online and card fraud spikes.",
        example: "we're seeing a lot of this with all the Black Friday deals",
      },
    };
  }
  if ((month === 11 && day > bf + 3) || (month === 12 && day <= 24)) {
    return {
      today,
      season: {
        name: "the run-up to Christmas",
        detail: `It's the run-up to Christmas, when lots of people are shopping online and waiting for ${uk ? "parcels" : "packages"}, and fraud teams are busy.`,
        example: "we see a lot of this in the run-up to Christmas",
      },
    };
  }
  if (month === 12) {
    return {
      today,
      season: {
        name: uk ? "the Boxing Day sales" : "the after-Christmas sales",
        detail: `It's just after Christmas: ${uk ? "the Boxing Day sales" : "the after-Christmas sales"}, gift cards and returns.`,
        example: `we always see a spike in fraud with the ${uk ? "Boxing Day" : "holiday"} sales`,
      },
    };
  }
  if (month === 1) {
    return {
      today,
      season: {
        name: uk ? "the January sales" : "the New Year sales",
        detail: `It's the new year, with ${uk ? "the January sales" : "New Year sales"} on and lots of people spending Christmas money and gift cards.`,
        example: `we see a lot of this with the ${uk ? "January" : "New Year"} sales`,
      },
    };
  }
  if (month === 2 && day <= 14) {
    return {
      today,
      season: {
        name: "Valentine's Day",
        detail: "It's the run-up to Valentine's Day, when lots of people are buying gifts online.",
        example: "we see a lot of this around Valentine's Day",
      },
    };
  }
  return { today };
}
