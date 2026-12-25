// JPL SBDB osculating elements at JD 2461200.5 in orbit/elements.json.
// Color, economically recoverable metal and ore grade are scenario assumptions.
export const asteroids: Record<
  string,
  { color: string; ore: number; grade: number }
> = {
  eros: { color: '#b89c89', ore: 4200000, grade: 0.44 },
  vesta: { color: '#c0bcb3', ore: 26000000, grade: 0.53 },
  psyche: { color: '#9fa3b1', ore: 59000000, grade: 0.71 },
}
