export function savedIdsMatch(goldenIds: string[], savedIds: string[]): boolean {
  if (goldenIds.length !== savedIds.length) return false
  return goldenIds.every((id, index) => id === savedIds[index])
}
