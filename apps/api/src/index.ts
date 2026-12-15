import { createApp, type ApiEnv } from './app.ts'
import { DisputeRun } from './engine/dispute-run.ts'
import { projectDispute, type DisputeMessage } from './engine/project-dispute.ts'
import { DurableRunDirectory, type DisputeRunNamespace, type EventQueue } from './engine/run-directory.ts'
import { D1TenantDirectory, type SqlDatabase } from './engine/tenant-directory.ts'
import { Shop } from './shop.ts'

export { DisputeRun }

type QueueMessage = { body: DisputeMessage; ack(): void }
type MessageBatch = { messages: QueueMessage[] }

type CreateLimiter = {
  limit(input: { key: string }): Promise<{ success: boolean }>
}

type WorkerEnv = ApiEnv & {
  ENGINE_DB: SqlDatabase
  DISPUTE_RUN: DisputeRunNamespace
  EVENTS?: EventQueue
  EVAL_TOKEN?: string
  SESSION_SIGNING_KEY?: string
  TURNSTILE_SECRET_KEY?: string
  SANDBOX_CREATE_LIMITER?: CreateLimiter
}

let shop: Shop | undefined

export default {
  fetch(request: Request, env: WorkerEnv): Promise<Response> {
    shop ??= openShop(env)
    return Promise.resolve(createApp(env.WEB_ORIGIN, shop).fetch(request))
  },
  async queue(batch: MessageBatch, env: WorkerEnv): Promise<void> {
    for (const message of batch.messages) {
      await projectDispute(env.ENGINE_DB, message.body)
      message.ack()
    }
  },
}

function openShop(env: WorkerEnv): Shop {
  const stores = {
    tenants: new D1TenantDirectory(env.ENGINE_DB),
    runs: new DurableRunDirectory(env.DISPUTE_RUN, env.EVENTS ?? null),
    index: env.ENGINE_DB,
  }
  return new Shop(env.EVAL_TOKEN ?? '', env.SESSION_SIGNING_KEY ?? '', stores, {
    turnstileSecret: env.TURNSTILE_SECRET_KEY,
    createLimiter: env.SANDBOX_CREATE_LIMITER,
  })
}
