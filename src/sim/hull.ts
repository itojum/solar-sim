export const shipParts = [34, 35, 36, 24] as const
export function hullParts(mass: number): [number, number, number, number] {
  return [0.012 * mass, 0.1 * mass, 0.004 * mass, 0.006 * mass]
}
