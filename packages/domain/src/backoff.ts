import { BACKOFF_BASE_MS, BACKOFF_MAX_MS, BACKOFF_MIN_MS } from './constants.ts'

export function backoffMs(retry: number, random: () => number): number {
  const ceiling = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** (retry - 1))
  return Math.max(BACKOFF_MIN_MS, Math.floor(random() * ceiling))
}
