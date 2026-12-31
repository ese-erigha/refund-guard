import { createApp, type ApiEnv } from './app.ts'
import { DisputeRun } from './engine/dispute-run.ts'
import { SpendGuard } from './engine/spend-guard-object.ts'
import { deleteExpiredTenants } from './engine/cleanup.ts'
import { DurableSpendClient, type SpendNamespace } from './engine/spend-guard.ts'
import { projectDispute, type DisputeMessage } from './engine/project-dispute.ts'
import { DurableRunDirectory, type DisputeRunNamespace, type EventQueue } from './engine/run-directory.ts'
import { D1TenantDirectory, type SqlDatabase } from './engine/tenant-directory.ts'
import { D1Commerce } from 'commerce'
import { Shop } from './shop.ts'

export { DisputeRun, SpendGuard }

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
  MCP_TOKEN?: string
  MCP_PUBLIC_TOKEN?: string
  SESSION_SIGNING_KEY?: string
  TURNSTILE_SECRET_KEY?: string
  SANDBOX_CREATE_LIMITER?: CreateLimiter
  SANDBOX_LIMITER?: CreateLimiter
  SPEND_GUARD?: SpendNamespace
  MODEL_DAILY_BUDGET_MICROS_DEMO?: string
  COMMERCE_DB?: SqlDatabase
}

let shop: Shop | undefined

export default {
  fetch(request: Request, env: WorkerEnv): Promise<Response> {
    shop ??= openShop(env)
    const mcp = { shop, mcpToken: env.MCP_TOKEN ?? '', mcpPublicToken: env.MCP_PUBLIC_TOKEN ?? '' }
    return Promise.resolve(createApp(env.WEB_ORIGIN, shop, mcp).fetch(request))
  },
  async queue(batch: MessageBatch, env: WorkerEnv): Promise<void> {
    for (const message of batch.messages) {
      await projectDispute(env.ENGINE_DB, message.body)
      message.ack()
    }
  },
  async scheduled(_controller: unknown, env: WorkerEnv): Promise<void> {
    const ids = await deleteExpiredTenants(env.ENGINE_DB, Date.now())
    if (!env.COMMERCE_DB) return
    for (const id of ids) await deleteCommerceTenant(env.COMMERCE_DB, id)
  },
}

function openShop(env: WorkerEnv): Shop {
  const stores = {
    tenants: new D1TenantDirectory(env.ENGINE_DB),
    runs: new DurableRunDirectory(env.DISPUTE_RUN, env.EVENTS ?? null),
    index: env.ENGINE_DB,
    commerce: env.COMMERCE_DB ? new D1Commerce(env.COMMERCE_DB) : undefined,
  }
  const budget = Number(env.MODEL_DAILY_BUDGET_MICROS_DEMO ?? '0')
  return new Shop(env.EVAL_TOKEN ?? '', env.SESSION_SIGNING_KEY ?? '', stores, {
    turnstileSecret: env.TURNSTILE_SECRET_KEY,
    createLimiter: env.SANDBOX_CREATE_LIMITER,
    runLimiter: env.SANDBOX_LIMITER,
    spend: env.SPEND_GUARD ? new DurableSpendClient(env.SPEND_GUARD, Number.isFinite(budget) ? budget : 0) : undefined,
  })
}

const COMMERCE_TABLES = [
  'shipment_event',
  'shipment',
  'order_line',
  'customer_order',
  'user_risk_profile',
  'refund_ledger',
  'replacement',
  'idempotency_key',
  'chaos_rule',
]

async function deleteCommerceTenant(db: SqlDatabase, tenantId: string): Promise<void> {
  for (const table of COMMERCE_TABLES) {
    await db.prepare(`DELETE FROM ${table} WHERE tenant_id = ?`).bind(tenantId).run()
  }
}
