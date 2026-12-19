// A scriptable stand-in for the Claude Messages API's streaming responses
// (server-sent events), used by the unit tests, the end-to-end test and the
// CPU measurement. Each scripted reply is consumed by one request.
//
// reply = { text?: string[], tools?: [{ name, input }], stop?: "end_turn" | "tool_use" | "refusal", chunkDelayMs?: number, json?: object }
// A non-streaming request (the after-call analysis) gets a plain JSON message
// whose text is `json` (or the text chunks) serialised.

let nextId = 1;

export function sseEvents(reply) {
  const events = [];
  const id = `msg_mock_${nextId++}`;
  events.push({
    type: "message_start",
    message: {
      id,
      type: "message",
      role: "assistant",
      model: "mock",
      content: [],
      stop_reason: null,
      stop_sequence: null,
      usage: { input_tokens: 900, output_tokens: 1, cache_read_input_tokens: 800, cache_creation_input_tokens: 0 },
    },
  });
  let index = 0;
  if (reply.text?.length) {
    events.push({ type: "content_block_start", index, content_block: { type: "text", text: "" } });
    for (const chunk of reply.text) {
      events.push({ type: "content_block_delta", index, delta: { type: "text_delta", text: chunk } });
    }
    events.push({ type: "content_block_stop", index });
    index++;
  }
  for (const tool of reply.tools ?? []) {
    const toolId = `toolu_mock_${nextId++}`;
    events.push({ type: "content_block_start", index, content_block: { type: "tool_use", id: toolId, name: tool.name, input: {} } });
    events.push({ type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: JSON.stringify(tool.input ?? {}) } });
    events.push({ type: "content_block_stop", index });
    index++;
  }
  const stop = reply.stop ?? (reply.tools?.length ? "tool_use" : "end_turn");
  events.push({
    type: "message_delta",
    delta: { stop_reason: stop, stop_sequence: null, ...(stop === "refusal" ? { stop_details: { type: "refusal", category: "general_harms", explanation: null } } : {}) },
    usage: { output_tokens: 40 },
  });
  events.push({ type: "message_stop" });
  return events;
}

export function jsonMessage(reply) {
  const text = reply.json !== undefined ? JSON.stringify(reply.json) : (reply.text ?? []).join("");
  return {
    id: `msg_mock_${nextId++}`,
    type: "message",
    role: "assistant",
    model: "mock",
    content: [{ type: "text", text }],
    stop_reason: reply.stop ?? "end_turn",
    stop_sequence: null,
    usage: { input_tokens: 900, output_tokens: 120 },
  };
}

export function sseStream(reply, signal) {
  const encoder = new TextEncoder();
  const events = sseEvents(reply);
  const delay = reply.chunkDelayMs ?? 0;
  return new ReadableStream({
    async start(controller) {
      for (const e of events) {
        if (delay && e.type === "content_block_delta") await new Promise((r) => setTimeout(r, delay));
        if (signal?.aborted) {
          controller.error(new DOMException("aborted", "AbortError"));
          return;
        }
        controller.enqueue(encoder.encode(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`));
      }
      controller.close();
    },
  });
}

/**
 * A fetch() replacement for the Anthropic SDK. Pass `script` (an array of
 * replies) and inspect `requests` (parsed JSON bodies) afterwards.
 */
export function mockClaudeFetch(script) {
  const requests = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(typeof init?.body === "string" ? init.body : new TextDecoder().decode(init.body));
    requests.push({ url: String(url), headers: Object.fromEntries(new Headers(init?.headers ?? {}).entries()), body });
    const reply = script.shift() ?? { text: ["Sorry, could you say that again?"] };
    const signal = init?.signal;
    if (signal?.aborted) throw new DOMException("aborted", "AbortError");
    if (!body.stream) {
      return new Response(JSON.stringify(jsonMessage(reply)), {
        status: 200,
        headers: { "content-type": "application/json", "request-id": "req_mock" },
      });
    }
    return new Response(sseStream(reply, signal), {
      status: 200,
      headers: { "content-type": "text/event-stream", "request-id": "req_mock" },
    });
  };
  return { fetch: fetchImpl, requests, script };
}
