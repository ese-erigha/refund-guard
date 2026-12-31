import { ERROR_CODE, HTTP_METHOD } from 'refund-guard-domain'

import { readSandboxToken } from '../../auth/sandbox-token.ts'
import { API_ORIGIN } from '../../config/public-config.ts'

export type ApiError = {
  code: string
  message: string
}

export type ApiResult<T> = { ok: true; status: number; body: T } | { ok: false; status: number; error: ApiError }

export type JsonRequest = {
  path: string
  method?: string
  body?: unknown
}

export async function getHealth(): Promise<{ ok: boolean }> {
  const headers = jsonHeaders(false)
  const response = await send('/health', HTTP_METHOD.GET, undefined, headers)
  if (!response.ok) throw new Error('The health check failed.')
  return response.json() as Promise<{ ok: boolean }>
}

export async function requestJson<T>(request: JsonRequest): Promise<ApiResult<T>> {
  const method = request.method ?? HTTP_METHOD.GET
  const headers = jsonHeaders(request.body !== undefined)
  const payload = request.body === undefined ? undefined : JSON.stringify(request.body)
  const response = await send(request.path, method, payload, headers)
  return readResult<T>(response)
}

async function send(path: string, method: string, body: string | undefined, headers: Headers): Promise<Response> {
  return fetch(`${API_ORIGIN}${path}`, { method, headers, body })
}

function jsonHeaders(hasBody: boolean): Headers {
  const headers = new Headers()
  headers.set('accept', 'application/json')
  if (hasBody) headers.set('content-type', 'application/json')
  const token = readSandboxToken()
  if (token !== null) headers.set('authorization', `Bearer ${token}`)
  return headers
}

async function readResult<T>(response: Response): Promise<ApiResult<T>> {
  const body: unknown = await response.json()
  if (!response.ok) {
    const error = readError(body)
    return { ok: false, status: response.status, error }
  }
  return { ok: true, status: response.status, body: body as T }
}

function readError(body: unknown): ApiError {
  if (typeof body !== 'object' || body === null) {
    return { code: ERROR_CODE.REQUEST_FAILED, message: 'The request failed.' }
  }
  const record = body as { error?: unknown }
  if (typeof record.error !== 'object' || record.error === null) {
    return { code: ERROR_CODE.REQUEST_FAILED, message: 'The request failed.' }
  }
  const error = record.error as { code?: unknown; message?: unknown }
  const code = typeof error.code === 'string' ? error.code : ERROR_CODE.REQUEST_FAILED
  const message = typeof error.message === 'string' ? error.message : 'The request failed.'
  return { code, message }
}
