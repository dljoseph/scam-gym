---
name: remember_name
used-by: Sam
runs: server/src/drill.ts (keeps the first name with this caller's memory, saved after the call)
---

# remember_name

Keeps the caller's first name, so that next time Julie can ask for them by name, as real scammers often do, and Sam can greet them properly. Sam asks first, and only if the caller gave their first name during the call. The name is saved with the caller's memory after the call, deleted with it after 90 days or when they say "forget me", and never put on the scorecard page.

## Description

Remembers the caller's first name for their next drill. Use it only after you asked whether to remember their name and they clearly said yes, with the first name they gave. Never guess a name, and never use it for anyone else's name.

## Input schema

```json
{
  "type": "object",
  "properties": {
    "name": { "type": "string", "description": "The caller's first name, as they said it, for example \"Priya\"." }
  },
  "required": ["name"],
  "additionalProperties": false
}
```
