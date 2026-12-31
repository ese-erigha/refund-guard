import { ERROR_CODE } from 'refund-guard-domain'

const BEARER = 'Bearer '
const TOKEN_MISSING = 'The MCP token is not set.'
const TOKEN_WRONG = 'The MCP token is wrong.'

export const MCP_ACCESS = {
  OPERATOR: 'operator',
  PUBLIC: 'public',
} as const

export type McpAccess = (typeof MCP_ACCESS)[keyof typeof MCP_ACCESS]

export type McpTokens = {
  mcpToken: string
  mcpPublicToken: string
}

export function readMcpAccess(authorization: string | null, tokens: McpTokens): McpAccess {
  const operator = tokens.mcpToken.trim()
  const publicToken = tokens.mcpPublicToken.trim()
  if (operator === '' && publicToken === '') {
    throw mcpAuthError(TOKEN_MISSING)
  }
  if (operator !== '' && tokensMatch(authorization, operator)) return MCP_ACCESS.OPERATOR
  if (publicToken !== '' && tokensMatch(authorization, publicToken)) return MCP_ACCESS.PUBLIC
  throw mcpAuthError(TOKEN_WRONG)
}

export function mcpAuthError(message: string): { status: number; body: { error: { code: string; message: string } } } {
  return { status: 401, body: { error: { code: ERROR_CODE.UNAUTHORIZED, message } } }
}

function tokensMatch(authorization: string | null, secret: string): boolean {
  if (authorization === null || !authorization.startsWith(BEARER)) return false
  const token = authorization.slice(BEARER.length)
  if (token.length !== secret.length) return false
  let mismatch = 0
  for (let index = 0; index < token.length; index += 1) {
    mismatch |= token.charCodeAt(index) ^ secret.charCodeAt(index)
  }
  return mismatch === 0
}
