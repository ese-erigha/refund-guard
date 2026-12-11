const STORAGE_KEY = 'refund-guard.sandbox-token'

export function readSandboxToken(): string | null {
  if (typeof localStorage === 'undefined') return null
  return localStorage.getItem(STORAGE_KEY)
}

export function writeSandboxToken(token: string): void {
  if (typeof localStorage === 'undefined') return
  localStorage.setItem(STORAGE_KEY, token)
}
