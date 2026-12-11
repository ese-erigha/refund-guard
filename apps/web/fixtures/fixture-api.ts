import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'

import { answerRequest } from './fixture-routes.ts'

/** Serves /health and /api/v1 from fixtures so the screens need no API process. */
export function fixtureApi(): Plugin {
  return {
    name: 'fixture-api',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = request.url ?? '/'
        if (path !== '/health' && !path.startsWith('/api/v1')) {
          next()
          return
        }
        void serveFixture(request, response)
      })
    },
  }
}

async function serveFixture(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const url = new URL(request.url ?? '/', 'http://fixture')
  const fixtureResponse = answerRequest(url.pathname)
  response.writeHead(fixtureResponse.status, { 'content-type': 'application/json' })
  response.end(JSON.stringify(await fixtureResponse.json()))
}
