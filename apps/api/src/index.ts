import { createApp, type ApiEnv } from './app.ts'

export default {
  fetch(request: Request, env: ApiEnv): Promise<Response> {
    return Promise.resolve(createApp(env.WEB_ORIGIN).fetch(request))
  },
}
