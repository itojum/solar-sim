import { pathToFileURL } from 'node:url'
import { writeFileSync } from 'node:fs'
const { createWorld, step, realUnits, regime, consumerIndex } = await import(
  pathToFileURL(process.argv[2]).href
)
const w = createWorld(+process.argv[3])
let day = 0
const rows = [
  'year,population,realGDP,perCapita,unemployment,wage,realWage,access,hours,switches,participation,hourly,goods,services,exports,embargoPct,groundImmigrants,nominalGDP,sector0,sector1,sector2,sector3,sector4,sector5,sector6,sector7,sector8,sector9,sector10,sector11,vacancies,living,consumption,investment,government,netExports,market,income,expenditure,arrears,closures,bankCrises,memoryMB,commercial,wear,capital',
]
const start = performance.now()
for (let year = 2026; year <= 2226; year++) {
  const events = w.chronicle.length
  let jobs = 0,
    level = 0,
    consumption = 0,
    arrears = 0,
    capital = 0,
    net = 0
  const book = [0, 0, 0, 0, 0, 0, 0],
    keys = [
      'investment',
      'government',
      'market',
      'income',
      'expenditure',
      'commercial',
      'wear',
    ]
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
      (f) => !f.mergedInto && f.accounts,
    )
    for (const f of countries) {
      f.accounts.sectors?.forEach((x, i) => (mix[i] += x))
      const a = f.accounts
      consumption += (a.household ?? 0) * w.usdPerCr
      net += (a.exports - a.imports) * w.usdPerCr
      if (a.audit)
        for (let i = 0; i < keys.length; i++)
          book[i] += a.audit[keys[i]] * w.usdPerCr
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
      capital +=
        ((b.capital?.stock ?? 0) + (b.capital?.legacyStock ?? 0)) * w.usdPerCr
      level +=
        (b.population *
          (b.households?.groups.reduce(
            (t, x) => t + x.standard * x.population,
            0,
          ) ?? 0)) /
        b.population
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
        jobs += Math.max(0, (x.openings ?? 0) - (x.workers ?? 0))
        arrears += (x.arrears ?? 0) * w.usdPerCr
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
        jobs / n,
        level / p,
        consumption / n,
        book[0] / n,
        book[1] / n,
        net / n,
        ...book.slice(2, 5).map((x) => x / n),
        arrears / n,
        w.chronicle
          .slice(events)
          .filter((e) => e.text.includes('採算悪化で閉鎖')).length,
        w.chronicle
          .slice(events)
          .filter((e) => e.text.includes('銀行が融資を制限')).length,
        process.memoryUsage().rss / 1048576,
        book[5] / n,
        book[6] / n,
        capital / n,
      ]
    : Array(44).fill(null)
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
