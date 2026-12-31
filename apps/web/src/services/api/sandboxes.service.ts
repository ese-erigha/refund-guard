import { ERROR_CODE, HTTP_METHOD } from 'refund-guard-domain'

import { clearSandboxToken, readSandboxToken, writeSandboxToken } from '../../auth/sandbox-token.ts'
import { mintTurnstileToken } from '../../auth/turnstile-client.ts'
import type { ApiResult, JsonRequest } from './http-client.ts'
import { requestJson } from './http-client.ts'

type SandboxBody = {
  sandboxToken: string
  expiresAt: number
}

let opening: Promise<boolean> | null = null

export async function openSandbox(): Promise<boolean> {
  if (readSandboxToken()) return true
  if (opening) return opening
  opening = createSandbox().finally(() => {
    opening = null
  })
  return opening
}

export async function requestWithSandbox<T>(request: JsonRequest): Promise<ApiResult<T>> {
  const ready = await openSandbox()
  if (!ready) return unavailable()
  const first = await requestJson<T>(request)
  if (first.ok || first.status !== 401) return first
  clearSandboxToken()
  const again = await openSandbox()
  if (!again) return first
  return requestJson<T>(request)
}

export async function resetSandbox(): Promise<ApiResult<SandboxBody>> {
  const request = { path: '/api/v1/sandboxes/reset', method: HTTP_METHOD.POST }
  const result = await requestWithSandbox<SandboxBody>(request)
  if (result.ok) writeSandboxToken(result.body.sandboxToken, result.body.expiresAt)
  return result
}

async function createSandbox(): Promise<boolean> {
  const turnstileToken = await mintTurnstileToken()
  const request = { path: '/api/v1/sandboxes', method: HTTP_METHOD.POST, body: { turnstileToken } }
  const result = await requestJson<SandboxBody>(request)
  if (!result.ok) return false
  writeSandboxToken(result.body.sandboxToken, result.body.expiresAt)
  return true
}

function unavailable(): ApiResult<never> {
  return { ok: false, status: 401, error: { code: ERROR_CODE.UNAUTHORIZED, message: 'The sandbox could not be opened.' } }
}
