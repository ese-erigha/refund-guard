/** Empty in dev, so the screen calls the Vite fixture on the same origin. */
export const API_ORIGIN = readOrigin(import.meta.env)

function readOrigin(raw: unknown): string {
  if (typeof raw !== 'object' || raw === null) return ''
  const record = raw as { VITE_API_ORIGIN?: unknown }
  if (typeof record.VITE_API_ORIGIN === 'string') return record.VITE_API_ORIGIN
  return ''
}
