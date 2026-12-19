---
name: end_drill
used-by: Julie
runs: server/src/drill.ts (switches to Sam's voice and instructions)
---

# end_drill

Ends the scam and hands the call to Sam. Julie uses it when the caller has clearly seen through her ("refused") or when the drill has to stop ("stopped"). A refusal only counts once the caller has spoken after the code was sent, so she can't end the drill in the same breath as sending it. A caller who reads the code out ends the drill on the server's side, without this tool.

## Description

Ends the scam drill and hands the call to the coach. Use it when the caller clearly refuses and has seen through the scam (outcome refused), or when the drill must stop for safety or because they asked (outcome stopped).

## Input schema

```json
{
  "type": "object",
  "properties": {
    "outcome": { "type": "string", "enum": ["refused", "stopped"] },
    "reason": { "type": "string", "description": "One short sentence on why the drill is ending." }
  },
  "required": ["outcome", "reason"],
  "additionalProperties": false
}
```
