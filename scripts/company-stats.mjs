export function companyStats(w) {
  const companies = Object.values(w.companies ?? {})
  let workshops = 0,
    units = 0,
    stakes = 0,
    paused = 0,
    hhi = 0,
    foreign = 0
  for (const b of Object.values(w.bases))
    for (const p of Object.values(b.plots ?? {})) {
      workshops++
      for (const l of p.lots) {
        units += l.units
        hhi += l.units ** 2 * 100
        if (l.owner) stakes++
        if (l.owner && w.companies?.[l.owner]?.country !== b.ownerId) foreign++
        if (l.stopped) paused += l.units
      }
    }
  if (!workshops) return
  const total = (key) => companies.reduce((n, f) => n + (f[key] ?? 0), 0)
  const cr = w.usdPerCr ?? 1
  return {
    workshops,
    units,
    stakes,
    paused,
    foreign,
    hhi: Math.round(hhi / workshops),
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
