---
name: end_call
used-by: Sam
runs: server/src/drill.ts (hangs up after the last words have played)
---

# end_call

Hangs up once Sam has said goodbye. The server estimates when the goodbye will have finished playing, from when its words were sent and how fast the voice speaks, and hangs up just after that, so the caller is neither cut off nor left in silence. If the caller talks over the goodbye, it hangs up at once.

## Description

Hangs up the call. Use it only after you have said goodbye.

## Input schema

```json
{ "type": "object", "properties": {}, "required": [], "additionalProperties": false }
```
