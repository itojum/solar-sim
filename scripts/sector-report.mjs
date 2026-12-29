// Average over actual observed closings. Monetary flow accounts are already annualized.
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

export function summarize(rows) {
  const byYear = new Map()
  for (const r of rows) {
    if (!byYear.has(r.year)) byYear.set(r.year, [])
    byYear.get(r.year).push(r)
  }
  return [...byYear].map(([year, sample]) => {
    const mean = (fn) => sample.reduce((n, r) => n + fn(r), 0) / sample.length
    const real = (fn) => mean((r) => (fn(r) * r.rate) / 1e12)
    const annual = (fn) => (real(fn) * 365.2425) / 30
    const gap = (a, b) =>
      Math.max(
        ...sample.map(
          (r) => Math.abs(r[a] - r[b]) / Math.max(1, Math.abs(r[a])),
        ),
      )
    return {
      year,
      months: sample.length,
      india: real((r) => r.india),
      metal: mean((r) => r.metal),
      world: real((r) => r.world),
      bySector: sample[0].sectors.map((_, i) => real((r) => r.sectors[i])),
      commerce: real((r) => r.total[5]),
      served: mean((r) => r.served),
      orders: mean((r) => r.orders),
      adjusted: mean((r) => r.quality),
      services: annual((r) => r.quality * r.price),
      maxGap: {
        client: gap('clients', 'bought'),
        household: gap('expenses', 'household'),
        export: gap('exports', 'imports'),
        provider: gap('expenses', 'output'),
        gdp: Math.max(
          ...sample.map(
            (r) =>
              Math.abs(r.total.reduce((a, b) => a + b, 0) - r.world) /
              Math.max(1, Math.abs(r.world)),
          ),
        ),
      },
    }
  })
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  for (const path of process.argv.slice(2)) {
    const rows = readFileSync(path, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    for (const row of summarize(rows))
      console.log(JSON.stringify({ path, ...row }))
  }
}
