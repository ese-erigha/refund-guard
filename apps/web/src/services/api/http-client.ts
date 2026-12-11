import { API_ORIGIN } from '../../config/public-config.ts'

export async function getHealth(): Promise<{ ok: boolean }> {
  const response = await fetch(`${API_ORIGIN}/health`)
  if (!response.ok) throw new Error('The health check failed.')
  return response.json() as Promise<{ ok: boolean }>
}
