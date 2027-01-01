export function closingTimes(values) {
  const sorted = values.toSorted((a, b) => a - b)
  const n = sorted.length
  const percentile = p => sorted[Math.ceil(n * p) - 1]
  return {
    n,
    median: n ? (sorted[(n - 1) >> 1] + sorted[n >> 1]) / 2 : null,
    p95: percentile(.95) ?? null,
    p99: percentile(.99) ?? null,
    max: sorted.at(-1) ?? null,
  }
}

// Attribute each sample once. Prefer nested market and production stages.
export function stages(profile) {
  const names = ['groundMarket', 'finishArea', 'prepareJobs', 'manufacture',
    'productionMonth', 'postMonthlySales', 'creditMonth', 'closeMonth',
    'checkVoyages', 'economy', 'step']
  const byId = new Map(profile.nodes.map(n => [n.id, n]))
  const hits = new Map()
  for (const id of profile.samples) hits.set(id, (hits.get(id) ?? 0) + 1)
  const counts = {}
  function visit(id, parent) {
    const { callFrame, children } = byId.get(id)
    const name = callFrame.functionName
    const rank = names.indexOf(name)
    const stage = rank >= 0 && rank < parent ? rank : parent
    const key = name === '(garbage collector)' || name === '(idle)'
      ? name : names[stage] ?? 'other'
    counts[key] = (counts[key] ?? 0) + (hits.get(id) ?? 0)
    for (const child of children ?? []) visit(child, stage)
  }
  visit(profile.nodes[0].id, names.length)
  return counts
}
