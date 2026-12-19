// One small Durable Object per scorecard, named by its random id. It keeps
// the record in its own SQLite storage and deletes everything when its alarm
// fires at the expiry time.

import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env";
import type { ScorecardRecord } from "./scorecard";

const KEY = "card";

export class ScorecardStore extends DurableObject<Env> {
  async put(record: ScorecardRecord): Promise<void> {
    await this.ctx.storage.put(KEY, record);
    await this.ctx.storage.setAlarm(record.expiresAt);
  }

  async read(): Promise<ScorecardRecord | undefined> {
    const record = await this.ctx.storage.get<ScorecardRecord>(KEY);
    if (record && record.expiresAt <= Date.now()) {
      await this.ctx.storage.deleteAll();
      return undefined;
    }
    return record;
  }

  async alarm(): Promise<void> {
    await this.ctx.storage.deleteAll();
  }
}
