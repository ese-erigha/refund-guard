import { createApp, type ApiEnv } from './app.ts'
import { Shop } from './shop.ts'

type WorkerEnv = ApiEnv & {
  EVAL_TOKEN?: string
  SESSION_SIGNING_KEY?: string
}

let shop: Shop | undefined

export default {
  fetch(request: Request, env: WorkerEnv): Promise<Response> {
    shop ??= new Shop(env.EVAL_TOKEN ?? '', env.SESSION_SIGNING_KEY ?? '')
    return Promise.resolve(createApp(env.WEB_ORIGIN, shop).fetch(request))
  },
}
