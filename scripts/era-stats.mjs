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
export function stages(profile, detail = {}) {
  const names = ['groundMarket', 'finishArea', 'prepareJobs', 'manufacture',
    'productionMonth', 'postMonthlySales', 'creditMonth', 'closeMonth',
    'checkVoyages', 'economy', 'step']
  const byId = new Map(profile.nodes.map(n => [n.id, n]))
  const hits = new Map()
  for (const id of profile.samples) hits.set(id, (hits.get(id) ?? 0) + 1)
  const counts = {}
  const roots = new Set(['step', 'finishDay', 'postMonthlySales', 'commerce', 'clearMarket'])
  function visit(id, parent, branch) {
    const { callFrame, children } = byId.get(id)
    const name = callFrame.functionName
    const rank = names.indexOf(name)
    const stage = rank >= 0 && rank < parent ? rank : parent
    const key = name === '(garbage collector)' || name === '(idle)'
      ? name : names[stage] ?? 'other'
    counts[key] = (counts[key] ?? 0) + (hits.get(id) ?? 0)
    // Ignore wrappers, then count the first named descendant of each root.
    if (roots.has(name)) branch = { root: name }
    else if (branch && !branch.child && name &&
      !['withTariffBook', 'withShipIds', 'withWorkplaces', 'finish', 'withDealFeed', 'withLoanIndex'].includes(name))
      branch = { root: branch.root, child: name }
    if (branch && (key === 'step' || key === 'postMonthlySales') && hits.has(id)) {
      const label = branch.root + '/' + (branch.child ?? '(self or wrappers)')
      const group = detail[key] ??= {}
      group[label] = (group[label] ?? 0) + hits.get(id)
    }
    for (const child of children ?? []) visit(child, stage, branch)
  }
  visit(profile.nodes[0].id, names.length)
  return counts
}

// Count end-of-day populations separately from month-end ownership rows.
// Keep only scalars. A transfer or abandonment must be visible the next day.
export function eraVolumes() {
  let baseDays = 0, inhabitedDays = 0, shipDays = 0
  let closings = 0, workplaces = 0, lots = 0, privateLots = 0
  return {
    afterDay(world) {
      for (const id in world.bases) {
        const b = world.bases[id]
        baseDays++
        if (!b.unmanned && b.status !== 'abandoned' && b.population >= 1)
          inhabitedDays++
      }
      for (const id in world.ships) if (world.ships[id]) shipDays++
    },
    closing(world) {
      closings++
      for (const b of Object.values(world.bases)) {
        if (b.status === 'abandoned') continue
        for (const name in b.plots) {
          workplaces++
          for (const lot of b.plots[name].lots) {
            lots++
            if (lot.owner) privateLots++
          }
        }
      }
    },
    take() {
      const row = { baseDays, inhabitedDays, shipDays, closings, workplaces, lots, privateLots }
      baseDays = inhabitedDays = shipDays = 0
      closings = workplaces = lots = privateLots = 0
      return row
    },
  }
}
