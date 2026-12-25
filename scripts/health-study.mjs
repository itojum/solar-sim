// Run with an esm bundle of src/sim/index.ts, a seed and output CSV path.
import { pathToFileURL } from 'node:url'
import { writeFileSync } from 'node:fs'
const { createWorld, step } = await import(pathToFileURL(process.argv[2]).href)
const seed = Number(process.argv[3])
const w = createWorld(seed)
const lines = [
  'year,population,life,deathPer1000,accessPercent,orderedPercent,elderPercent',
]
const start = performance.now()
let day = 0
for (let year = 2026; year <= 2226; year++) {
  let deaths = 0,
    exposure = 0,
    need = 0,
    served = 0,
    orders = 0
  const until = (Date.UTC(year, 0, 1) - Date.UTC(2026, 0, 1)) / 86400000
  for (; day < until;) {
    step(w)
    if (++day % 30) continue
    for (const b of Object.values(w.bases)) {
      if (!b.population || b.unmanned || b.status === 'abandoned') continue
      const counts = b.demography?.recent.at(-1)
      if (counts) {
        deaths += counts[1] + counts[2] + counts[3]
        exposure += (b.population * 30) / 365.2425
      }
      const m = b.serviceMarket?.医療
      if (m) {
        need += m.need
        served += m.served
        orders += m.orders
      }
    }
  }
  let p = 0,
    l = 0,
    e = 0
  for (const b of Object.values(w.bases)) {
    if (!b.population || b.unmanned || b.status === 'abandoned') continue
    p += b.population
    l += b.population * b.demography.lifeExpectancy
    e += b.population * b.demography.elder
  }
  const row = [
    year,
    p,
    l / p,
    exposure ? (1000 * deaths) / exposure : null,
    need ? (100 * served) / need : null,
    need ? (100 * orders) / need : null,
    (100 * e) / p,
  ]
  if (row.some((v) => v !== null && !Number.isFinite(v)))
    throw Error(String(row))
  lines.push(row.map((v) => (v === null ? '' : +v.toFixed(4))).join(','))
  if ((year - 2026) % 20 === 0 || year % 50 === 0) {
    writeFileSync(process.argv[4], lines.join('\n') + '\n')
    console.log(lines.at(-1), ((performance.now() - start) / 1000).toFixed(2))
  }
}
