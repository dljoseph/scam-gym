# Tools

Two kinds of tool live here.

## Tools Julie and Sam can use on a call

Each file is one tool the model can call: what it does (for people), the exact description the model sees ("Description") and its input schema ("Input schema"). The server sends them to Claude as they are written here; the code that carries each one out is named in the file's front matter. Which character may use which tool is set in the `tools:` line of `../identity/julie.md` and `../identity/sam.md`.

| Tool | Used by | What it does |
|---|---|---|
| [`send_security_code`](send_security_code.md) | Julie | Texts the practice code to the caller |
| [`end_drill`](end_drill.md) | Julie | Ends the scam and hands over to Sam |
| [`send_scorecard`](send_scorecard.md) | Sam | Saves the scorecard texted after the call |
| [`end_call`](end_call.md) | Sam | Hangs up after goodbye |
| [`forget_me`](forget_me.md) | Sam | Deletes everything Scam Gym remembers about the caller |
| [`remember_name`](remember_name.md) | Sam | Keeps the caller's first name for next time, only after they say yes |

## Services and MCP servers for people working on Scam Gym

| Service | What for | How |
|---|---|---|
| Twilio | The phone number, Conversation Relay (speech in and out, turn-taking, interruptions) and the practice texts | REST API with the account's credentials; Twilio's MCP server for development (`mcp.example.json`) |
| Anthropic Claude | Julie (a fast model), Sam and the after-call review | Messages API, streaming |
| Cloudflare | Workers and Durable Objects run the call server | Wrangler (`server/`); Cloudflare's MCP server for development |

`mcp.example.json` lists MCP servers that help when working on Scam Gym, in the common `mcpServers` format. Copy the entries you need into your own tool's MCP settings (Claude Code `.mcp.json`, Codex `config.toml`, Gemini CLI `settings.json`, Cursor `mcp.json`). Secrets are `${VARIABLE}` placeholders: real values go in your tool's secret store or a local `.env`, never in this repository. Pin a version before relying on any package.
