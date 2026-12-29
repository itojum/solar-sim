export function companyStats(w) {
  const companies = Object.values(w.companies ?? {})
  let workshops = 0,
    units = 0,
    stakes = 0,
    paused = 0,
    hhi = 0,
    capacity = 0,
    output = 0,
    producing = 0,
    foreign = 0
  for (const b of Object.values(w.bases))
    for (const p of Object.values(b.plots ?? {})) {
      workshops++
      let production = 0,
        squares = 0
      for (const l of p.lots) {
        capacity += (l.weight ?? l.units) ** 2 * 100
        if (p.item >= 0 && l.made > 0) {
          production += l.made
          squares += l.made ** 2
        }
        units += l.units
        hhi += l.units ** 2 * 100
        if (l.owner) stakes++
        if (l.owner && w.companies?.[l.owner]?.country !== b.ownerId) foreign++
        if (l.stopped) paused += l.units
      }
      if (production > 0) {
        producing++
        output += (10000 * squares) / (production * production)
      }
    }
  if (!workshops) return
  const total = (key) => companies.reduce((n, f) => n + (f[key] ?? 0), 0)
  const cr = w.usdPerCr ?? 1
  const projects = Object.values(w.orbitalDepots ?? {}).filter((d) => d.project)
  for (const { rights, project, colony } of projects) {
    const units = Object.values(rights.shares).reduce((sum, n) => sum + n, 0)
    const funds =
      project.construction +
      project.target +
      colony.sales +
      (colony.labFees ?? 0)
    const used = project.reserves + project.payouts + colony.outlay
    if (units !== 100 || !(Math.abs(used - funds) <= 1e-8 * Math.max(1, funds)))
      throw new Error('軌道施設の持分または資金不一致')
  }
  return {
    telemetryPaid: Math.round(
      Object.values(w.bases).reduce(
        (v, b) => v + (b.serviceMarket?.情報通信?.clients?.telemetryPaid ?? 0),
        0,
      ) * cr,
    ),
    diversified: companies.filter((f) =>
      f.branches.some((r) => r.name !== f.specialty),
    ).length,
    orbitProjects: projects.length,
    orbitInvestors: companies.filter((f) => f.orbitPaid).length,
    orbitPaid: Math.round(total('orbitPaid') * cr),
    orbitReceived: Math.round(total('orbitReceived') * cr),
    orbitEstate: Math.round(total('orbitEstate') * cr),
    workshops,
    units,
    stakes,
    paused,
    foreign,
    hhi: Math.round(hhi / workshops),
    capacityHhi: Math.round(capacity / workshops),
    producing,
    outputHhi: producing ? Math.round(output / producing) : null,
    founded: companies.length,
    exited: companies.filter((f) => f.closed).length,
    rated: companies.filter((f) => f.score != null && !f.closed).length,
    purchases: total('purchases'),
    extensions: total('extensions'),
    minorities: total('minorities'),
    drawn: Math.round(total('drawn') * cr),
    debt: Math.round(total('debt') * cr),
    defaults: companies.filter((f) => f.defaulted).length,
    invested: Math.round(total('invested') * cr),
    received: Math.round(total('received') * cr),
    awards: total('awards'),
    breaches: total('breaches'),
    fulfilled: total('fulfilled'),
  }
}
