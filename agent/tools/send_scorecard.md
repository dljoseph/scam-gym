---
name: send_scorecard
used-by: Sam
runs: server/src/drill.ts and server/src/scorecard.ts (texted after the call, with a private link; on a call in the browser, the link appears on the page instead)
---

# send_scorecard

Saves the headline, red flags and tip Sam chose. When the caller hangs up, the server adds the after-call review (`../skills/scorecard-review/SKILL.md`), stores a private scorecard page that deletes itself after 30 days, and texts the caller the link.

## Description

Saves the caller's scorecard. As soon as they hang up, they get a private link to a page showing their call with the red flags marked: by text, or on the Scam Gym page if they took the call in their browser. Use it once, near the end of the debrief.

## Input schema

```json
{
  "type": "object",
  "properties": {
    "headline": { "type": "string", "description": "One line on how they did, e.g. 'You spotted the scam and refused the code.'" },
    "red_flags": {
      "type": "array",
      "items": { "type": "string" },
      "description": "Two or three short red flags from their call."
    },
    "tip": { "type": "string", "description": "One short tip to remember." }
  },
  "required": ["headline", "red_flags", "tip"],
  "additionalProperties": false
}
```
