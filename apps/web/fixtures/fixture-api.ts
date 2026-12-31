import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'

import { HTTP_METHOD } from 'refund-guard-domain'

import { answerRequest } from './fixture-routes.ts'

/** Serves /health, /api/v1, and /mcp from fixtures so the screens need no API process. */
export function fixtureApi(): Plugin {
  return {
    name: 'fixture-api',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = request.url ?? '/'
        if (path !== '/health' && path !== '/mcp' && !path.startsWith('/api/v1') && !path.startsWith('/health?') && !path.startsWith('/mcp?')) {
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
  const body = await readBody(request)
  const call = {
    method: request.method ?? HTTP_METHOD.GET,
    pathname: url.pathname,
    search: url.search,
    body,
    now: Date.now(),
    authorization: request.headers.authorization,
  }
  const fixtureResponse = answerRequest(call)
  const headers: Record<string, string> = {}
  const contentType = fixtureResponse.headers.get('content-type')
  if (contentType !== null) headers['content-type'] = contentType
  const bytes = Buffer.from(await fixtureResponse.arrayBuffer())
  response.writeHead(fixtureResponse.status, headers)
  response.end(bytes)
}

async function readBody(request: IncomingMessage): Promise<unknown> {
  if (request.method === HTTP_METHOD.GET || request.method === HTTP_METHOD.HEAD) return undefined
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(Buffer.from(chunk))
  if (chunks.length === 0) return undefined
  const text = Buffer.concat(chunks).toString('utf8')
  if (text.length === 0) return undefined
  try {
    return JSON.parse(text) as unknown
  } catch {
    return undefined
  }
}
