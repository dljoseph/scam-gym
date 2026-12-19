// The recent lessons for each drill: one small Durable Object per drill
// ("bank", "parcel", "tech") holding its playbook (lessons.ts). Playbooks hold
// nothing about any one caller, so they don't expire; each new drill rewrites
// its playbook.

import { DurableObject } from "cloudflare:workers";
import type { Env } from "./env";
import type { ScamType } from "./locale";
import { cleanPlaybook, type LessonsPort, type Playbook } from "./lessons";

const KEY = "playbook";

export class LessonsStore extends DurableObject<Env> {
  async read(): Promise<Playbook | undefined> {
    return this.ctx.storage.get<Playbook>(KEY);
  }

  async write(playbook: Playbook): Promise<void> {
    await this.ctx.storage.put(KEY, playbook);
  }
}

export function durableObjectLessons(env: Env): LessonsPort {
  const stub = (scam: ScamType) => env.LESSONS.get(env.LESSONS.idFromName(scam)) as DurableObjectStub<LessonsStore>;
  return {
    read: async (scam) => cleanPlaybook(await stub(scam).read()),
    write: async (scam, playbook) => stub(scam).write(playbook),
  };
}
