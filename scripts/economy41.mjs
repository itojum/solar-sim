import { pathToFileURL } from 'node:url'
import { writeFileSync } from 'node:fs'
const { createWorld, step, realUnits, regime, consumerIndex } = await import(
  pathToFileURL(process.argv[2]).href
)
const w = createWorld(+process.argv[3])
let day = 0
const rows = [
  'year,population,realGDP,perCapita,unemployment,wage,realWage,access,hours,switches,participation,hourly,goods,services,exports,embargoPct,groundImmigrants,nominalGDP,sector0,sector1,sector2,sector3,sector4,sector5,sector6,sector7,sector8,sector9,sector10,sector11',
]
const start = performance.now()
for (let year = 2026; year <= 2226; year++) {
  const mix = Array(12).fill(0)
  let goods = 0,
    pairs = 0,
    closed = 0,
    immigrants = 0,
    exports = 0,
    nominal = 0,
    p = 0,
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
    const countries = Object.values(w.factions).filter(
      (f) => !f.mergedInto && f.accounts?.residents > 0,
    )
    for (const f of countries) {
      f.accounts.sectors?.forEach((x, i) => (mix[i] += x))
      exports += f.accounts.exports * w.usdPerCr
      nominal += f.accounts.gdp * w.usdPerCr
      for (const other of countries)
        if (f.id < other.id) {
          pairs++
          if (regime(w, f.id, other.id) === '全面禁輸') closed++
        }
    }
    for (const b of Object.values(w.bases)) {
      if (b.status === 'abandoned') continue
      if (b.plant)
        for (let i = 0; i < w.basePrices.length; i++)
          goods +=
            ((w.basePrices[i] *
              (realUnits
                ? realUnits(b.plant, i)
                : b.plant.made[i] - b.plant.inputs[i]) *
              365.2425) /
              30) *
            w.usdPerCr
      const move = b.demography?.groundMove
      if (move && w.bases[move.to]?.ownerId !== b.ownerId)
        immigrants += move.people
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
        (100 * force) / p,
        ((g / (force - u) / (h / emp)) * 7) / 365.2425,
        goods / p,
        (g - goods) / p,
        exports / n,
        (100 * closed) / Math.max(1, pairs),
        immigrants,
        nominal / n,
        ...mix.map((x) => (100 * x) / mix.reduce((a, b) => a + b)),
      ]
    : Array(28).fill(null)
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
