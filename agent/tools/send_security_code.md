---
name: send_security_code
used-by: Julie
runs: server/src/drill.ts (texts the code through Twilio Programmable Messaging)
---

# send_security_code

Texts a fresh six-digit practice code to the caller's own number, worded by the drill's "Code text" (every text starts "Scam Gym practice drill"). Julie never sees the code, so she can't leak it, and the server, not the model, decides whether the caller read it out. It works once per drill. On a call taken in the browser there is no phone to text, so the same text appears on the Scam Gym page instead; Julie isn't told the difference. Julie usually says she's sending the code just before using this tool, and her words take a few seconds to speak, so the server holds the text until she has said them (up to `MAX_CODE_DELAY_MS`).

## Description

Texts a one-time security code to the caller's phone, as part of the drill. You never see the code. Use it once, early in the call, then ask the caller to read the code back to you.

## Input schema

```json
{ "type": "object", "properties": {}, "required": [], "additionalProperties": false }
```
