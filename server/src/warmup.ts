// Warm the Claude streaming code path before the caller's first turn.
//
// On the Workers Free plan each WebSocket message gets about 10 ms of CPU.
// The first streamed reply on a fresh isolate costs several times more than
// later ones, because V8 is still compiling the SDK's stream-parsing code.
// The setup message arrives while Twilio is still playing the welcome
// greeting and needs almost no CPU of its own, so we spend its budget running
// a canned, in-memory response through the same SDK path. Nothing leaves the
// Worker and no tokens are used.

import Anthropic from "@anthropic-ai/sdk";

const encoder = new TextEncoder();

function cannedEvents(): string {
  const events: object[] = [
    {
      type: "message_start",
      message: {
        id: "msg_warmup",
        type: "message",
        role: "assistant",
        model: "warmup",
        content: [],
        stop_reason: null,
        stop_sequence: null,
        usage: { input_tokens: 1, output_tokens: 1 },
      },
    },
    { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
    ...Array.from({ length: 12 }, () => ({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Warm up. " } })),
    { type: "content_block_stop", index: 0 },
    { type: "content_block_start", index: 1, content_block: { type: "tool_use", id: "toolu_warmup", name: "warmup", input: {} } },
    { type: "content_block_delta", index: 1, delta: { type: "input_json_delta", partial_json: '{"a":"b"}' } },
    { type: "content_block_stop", index: 1 },
    { type: "message_delta", delta: { stop_reason: "tool_use", stop_sequence: null }, usage: { output_tokens: 20 } },
    { type: "message_stop" },
  ];
  return events.map((e) => `event: ${(e as { type: string }).type}\ndata: ${JSON.stringify(e)}\n\n`).join("");
}

let warmed = false;

/** Runs once per isolate; later calls return straight away. */
export async function warmUpClaudeStreaming(): Promise<void> {
  if (warmed) return;
  warmed = true;
  const body = encoder.encode(cannedEvents());
  const client = new Anthropic({
    apiKey: "warmup",
    maxRetries: 0,
    fetch: (async () =>
      new Response(body, { headers: { "content-type": "text/event-stream" } })) as unknown as typeof fetch,
  });
  const stream = client.beta.messages.stream({
    model: "warmup",
    max_tokens: 16,
    messages: [{ role: "user", content: "warm up" }],
  });
  for await (const event of stream) {
    if (event.type === "content_block_delta" && event.delta.type === "text_delta") JSON.stringify({ type: "text", token: event.delta.text });
  }
  await stream.finalMessage();
}
