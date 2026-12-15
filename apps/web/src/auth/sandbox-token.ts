const STORAGE_KEY = 'refund-guard.sandbox-token'

type TokenStore = {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

type StoredSandbox = {
  token: string
  expiresAt: number
}

export function readSandboxToken(store: TokenStore | null = browserStore(), now = Date.now()): string | null {
  return readStoredSandbox(store, now)?.token ?? null
}

export function writeSandboxToken(token: string, expiresAt: number, store: TokenStore | null = browserStore()): void {
  const record: StoredSandbox = { token, expiresAt }
  store?.setItem(STORAGE_KEY, JSON.stringify(record))
}

export function clearSandboxToken(store: TokenStore | null = browserStore()): void {
  store?.removeItem(STORAGE_KEY)
}

function readStoredSandbox(store: TokenStore | null, now: number): StoredSandbox | null {
  const raw = store?.getItem(STORAGE_KEY)
  if (!raw) return null
  const stored = parseStored(raw)
  if (!stored) return null
  if (stored.expiresAt <= now) {
    store?.removeItem(STORAGE_KEY)
    return null
  }
  return stored
}

function parseStored(raw: string): StoredSandbox | null {
  if (!raw.startsWith('{')) return { token: raw, expiresAt: Number.MAX_SAFE_INTEGER }
  try {
    const value = JSON.parse(raw) as { token?: unknown; expiresAt?: unknown }
    if (typeof value.token !== 'string' || typeof value.expiresAt !== 'number') return null
    return { token: value.token, expiresAt: value.expiresAt }
  } catch {
    return null
  }
}

function browserStore(): TokenStore | null {
  if (typeof localStorage === 'undefined') return null
  return localStorage
}
