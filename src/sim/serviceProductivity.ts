// The previous settlement's paid share of required work saves staff time.
// No order history, including old saves, means no saving.
export function serviceProductivity(coverage?: number, tools = 0) {
  // Digital workflows can delegate more routine tasks. A higher invoice
  // alone never buys extra productivity.
  return 1 + (0.06 + 0.006 * Math.min(5, Math.max(0, tools))) * (coverage ?? 0)
}
