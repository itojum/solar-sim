import { pathToFileURL } from 'node:url'
import { writeFileSync } from 'node:fs'
const { createWorld, step, consumerIndex } = await import(
  pathToFileURL(process.argv[2]).href
)
const w = createWorld(+process.argv[3])
let day = 0
const rows = [
  'year,population,realGDP,perCapita,unemployment,wage,realWage,access,hours,switches',
]
const start = performance.now()
for (let year = 2026; year <= 2226; year++) {
  let p = 0,
    g = 0,
    force = 0,
    u = 0,
    pay = 0,
    real = 0,
    paid = 0,
    need = 0,
    served = 0,
    h = 0,
    n = 0,
    switches = 0,
    emp = 0
  const until = (Date.UTC(year, 0, 1) - Date.UTC(2026, 0, 1)) / 86400000
  for (; day < until;) {
    step(w)
    if (++day % 30) continue
    n++
    for (const b of Object.values(w.bases)) {
      if (b.status === 'abandoned') continue
      g += (b.accounts?.real ?? 0) * w.usdPerCr
      if (!b.population || b.unmanned) continue
      p += b.population
      const l = b.labor,
        m = b.serviceMarket?.医療
      if (m) {
        need += m.need
        served += m.served
      }
      if (!l) continue
      force += l.force
      u += l.unemployed
      paid += l.paidWorkers ?? l.employed
      pay += l.payroll * w.usdPerCr
      real += (l.payroll * w.usdPerCr * 100) / consumerIndex(b)
      switches += l.switches ?? 0
      for (const x of Object.values(b.businesses ?? {})) {
        if (x.workers) {
          emp += x.workers
          h += x.workers * (x.hours ?? 40)
        }
      }
    }
  }
  const pop = Object.values(w.bases).reduce(
    (t, b) => t + (b.status === 'abandoned' || b.unmanned ? 0 : b.population),
    0,
  )
  const values = n
    ? [
        g / n,
        g / p,
        (100 * u) / force,
        pay / paid,
        real / paid,
        (100 * served) / need,
        h / emp,
        switches / n,
      ]
    : Array(8).fill(null)
  if (values.some((v) => v !== null && !Number.isFinite(v))) throw Error(year)
  rows.push(
    [
      year,
      Math.round(pop),
      ...values.map((v) => (v == null ? '' : +v.toFixed(5))),
    ].join(','),
  )
  if (year % 25 === 0 || year === 2226) {
    console.log(rows.at(-1), Math.round((performance.now() - start) / 1000))
    writeFileSync(process.argv[4], rows.join('\n') + '\n')
  }
}
