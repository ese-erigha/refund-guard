/** Empty in dev, so the screen calls the Vite fixture on the same origin. */
export const API_ORIGIN = readValue(import.meta.env, 'VITE_API_ORIGIN')
export const TURNSTILE_SITE_KEY = readValue(import.meta.env, 'VITE_TURNSTILE_SITE_KEY')

function readValue(raw: unknown, key: string): string {
  if (typeof raw !== 'object' || raw === null) return ''
  const record = raw as Record<string, unknown>
  const value = record[key]
  if (typeof value !== 'string') return ''
  return value
}
