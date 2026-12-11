import { ERROR_CODE } from 'refund-guard-domain'
import { Hono } from 'hono'

export type ApiEnv = {
  WEB_ORIGIN: string
}

export function createApp(webOrigin: string): Hono {
  const app = new Hono()

  app.use('*', async (c, next) => {
    const origin = c.req.header('Origin')
    if (origin === webOrigin) {
      c.header('Access-Control-Allow-Origin', origin)
      c.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
      c.header('Access-Control-Allow-Headers', 'Content-Type, Authorization')
      c.header('Vary', 'Origin')
    }
    if (c.req.method === 'OPTIONS') return c.body(null, 204)
    await next()
  })

  app.get('/health', (c) => c.json({ ok: true }))

  app.all('/api/v1/*', (c) => {
    const body = {
      error: {
        code: ERROR_CODE.NOT_FOUND,
        message: 'The resource was not found.',
      },
    }
    return c.json(body, 404)
  })

  return app
}
