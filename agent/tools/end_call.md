---
name: end_call
used-by: Sam
runs: server/src/drill.ts (hangs up after the last words have played)
---

# end_call

Hangs up once Sam has said goodbye, after a short pause so the last words aren't cut off.

## Description

Hangs up the call. Use it only after you have said goodbye.

## Input schema

```json
{ "type": "object", "properties": {}, "required": [], "additionalProperties": false }
```
