// One Durable Object per phone call, named by the Twilio CallSid. It holds
// the Conversation Relay WebSocket using the Hibernation API, so the object
// can sleep (and stop billing duration) while the caller is talking, and
// keeps the drill state in its SQLite-backed storage between messages.

import Anthropic from "@anthropic-ai/sdk";
import { DurableObject } from "cloudflare:workers";
import { Drill, type DrillState, type DrillStore } from "./drill";
import { settings, type Env } from "./env";
import { newScorecardId } from "./scorecard";
import type { ScorecardStore } from "./scorecard-store";
import { sendSms } from "./twilio";
import type { CallWatch } from "./call-watch";
import { warmUpClaudeStreaming } from "./warmup";
import { memoryFor } from "./memory-setup";
import { durableObjectLessons } from "./lessons-store";

const STATE_KEY = "drill";
const HANGUP_KEY = "hangup";

export class CallSession extends DurableObject<Env> {
  private drill?: Drill;

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get("upgrade")?.toLowerCase() !== "websocket") {
      return new Response("Expected a WebSocket upgrade", { status: 426 });
    }
    if (this.ctx.getWebSockets().length > 0) {
      // One relay socket per call. A reconnect arrives after the old one closed.
      return new Response("This call already has a relay connection", { status: 409 });
    }
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    // Hard stop for runaway calls, whatever happens on the Twilio side.
    await this.ctx.storage.setAlarm(Date.now() + settings(this.env).maxCallSeconds * 1000);
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== "string") return;
    await this.drillFor(ws).handle(message);
  }

  async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    log("relay.closed", { code });
    await this.drillFor(ws).onClose();
    await this.ctx.storage.deleteAlarm();
    try {
      ws.close(1000, "Call ended");
    } catch {
      // Already closed.
    }
  }

  async webSocketError(ws: WebSocket, error: unknown): Promise<void> {
    log("relay.socket_error", { error: String(error) });
  }

  async alarm(): Promise<void> {
    // Either a scheduled hang-up after the coach's goodbye, or the call's time limit.
    const reason = (await this.ctx.storage.get<string>(HANGUP_KEY)) ?? "time_limit";
    log("call.hangup", { reason });
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(JSON.stringify({ type: "end", handoffData: JSON.stringify({ reason }) }));
      } catch {
        // The socket may already be gone.
      }
    }
  }

  private drillFor(ws: WebSocket): Drill {
    if (!this.drill) {
      const env = this.env;
      const storage = this.ctx.storage;
      const store: DrillStore = {
        load: () => storage.get<DrillState>(STATE_KEY),
        save: (state) => storage.put(STATE_KEY, state),
        clear: async () => {
          await storage.deleteAlarm();
          await storage.deleteAll();
        },
      };
      this.drill = new Drill(
        {
          settings: settings(env),
          llm: new Anthropic({
            apiKey: env.ANTHROPIC_API_KEY,
            baseURL: env.ANTHROPIC_BASE_URL || undefined,
            maxRetries: 1,
          }),
          store,
          sendSms: (to, body) => sendSms(env, to, body),
          saveScorecard: env.PUBLIC_BASE_URL
            ? async (record) => {
                const id = newScorecardId();
                const stub = env.SCORECARDS.get(env.SCORECARDS.idFromName(id)) as DurableObjectStub<ScorecardStore>;
                await stub.put(record);
                return `${env.PUBLIC_BASE_URL!.replace(/\/$/, "")}/s/${id}`;
              }
            : undefined,
          scheduleHangup: async (delayMs) => {
            await storage.put(HANGUP_KEY, "goodbye");
            await storage.setAlarm(Date.now() + delayMs);
          },
          now: () => Date.now(),
          log,
          warmUp: warmUpClaudeStreaming,
          memory: memoryFor(env, log),
          memoryDays: settings(env).memoryDays,
          lessons: env.LEARNING === "on" && env.LESSONS ? durableObjectLessons(env) : undefined,
          report: async (callSid, update) => {
            await (env.CALL_WATCH.get(env.CALL_WATCH.idFromName(callSid)) as DurableObjectStub<CallWatch>).update(update);
          },
        },
        ws,
      );
    }
    this.drill.socket = ws;
    return this.drill;
  }
}

function log(event: string, data: Record<string, unknown> = {}): void {
  // Structured logs for Workers Logs. Callers' words are redacted before they get here.
  console.log(JSON.stringify({ event, ...data }));
}
