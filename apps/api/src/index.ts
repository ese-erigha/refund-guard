import { createApp, type ApiEnv } from './app.ts'
import { DisputeRun } from './engine/dispute-run.ts'
import { DurableRunDirectory, type DisputeRunNamespace } from './engine/run-directory.ts'
import { D1TenantDirectory, type SqlDatabase } from './engine/tenant-directory.ts'
import { Shop } from './shop.ts'

export { DisputeRun }

type WorkerEnv = ApiEnv & {
  ENGINE_DB: SqlDatabase
  DISPUTE_RUN: DisputeRunNamespace
  EVAL_TOKEN?: string
  SESSION_SIGNING_KEY?: string
}

let shop: Shop | undefined

export default {
  fetch(request: Request, env: WorkerEnv): Promise<Response> {
    shop ??= openShop(env)
    return Promise.resolve(createApp(env.WEB_ORIGIN, shop).fetch(request))
  },
}

function openShop(env: WorkerEnv): Shop {
  const stores = {
    tenants: new D1TenantDirectory(env.ENGINE_DB),
    runs: new DurableRunDirectory(env.DISPUTE_RUN),
  }
  return new Shop(env.EVAL_TOKEN ?? '', env.SESSION_SIGNING_KEY ?? '', stores)
}
