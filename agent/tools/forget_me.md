---
name: forget_me
used-by: Sam
runs: server/src/drill.ts (deletes the caller's memory from Twilio Conversation Memory and from Scam Gym's own store)
---

# forget_me

Deletes everything Scam Gym remembers about the caller's drills, everywhere it is kept, and stops this call's drill from being remembered. Sam uses it as soon as the caller asks to be forgotten, at any point in the debrief, then confirms in one sentence.

## Description

Deletes everything Scam Gym remembers about this caller's past drills, and makes sure this drill isn't remembered either. Use it as soon as the caller asks you to forget them or not to remember their calls, then confirm it's done in one short sentence.

## Input schema

```json
{ "type": "object", "properties": {}, "required": [], "additionalProperties": false }
```
