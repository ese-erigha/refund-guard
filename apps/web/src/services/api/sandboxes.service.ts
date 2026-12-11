import { writeSandboxToken } from '../../auth/sandbox-token.ts'
import type { ApiResult } from './http-client.ts'
import { requestJson } from './http-client.ts'

type ResetBody = {
  sandboxToken: string
  expiresAt: number
}

export async function resetSandbox(): Promise<ApiResult<ResetBody>> {
  const request = { path: '/api/v1/sandboxes/reset', method: 'POST' }
  const result = await requestJson<ResetBody>(request)
  if (result.ok) writeSandboxToken(result.body.sandboxToken)
  return result
}
