// The previous settlement's paid share of required work saves staff time.
// No order history, including old saves, means no saving.
export function serviceProductivity(coverage?: number) {
  return 1 + 0.06 * (coverage ?? 0)
}
