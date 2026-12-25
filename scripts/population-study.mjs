// Use game revision 8445188 for the published study. See docs/reports/README.md.
import { pathToFileURL } from 'node:url'
import { writeFileSync } from 'node:fs'
const { createWorld, step } = await import(pathToFileURL(process.argv[2]).href)
const output = process.argv[3] || '/tmp/population-study.json'
const w = createWorld(Number(process.argv[5] || 2026))
const series = {}
let data = {}
const start = Date.UTC(2026, 0, 1)
for (
  let year = 2026, day = 0;
  year <= Number(process.argv[4] || 2226);
  year++
) {
  const until = (Date.UTC(year, 0, 1) - start) / 86400000
  for (; day < until;) {
    step(w)
    day++
    if (day % 30) continue
    for (const b of Object.values(w.bases)) {
      const f = b.ownerId,
        d = b.demography
      if (!d || !b.population || b.unmanned || b.status === 'abandoned')
        continue
      const r = (data[f] ??= Array(9).fill(0))
      const counts = d.recent.at(-1)
      if (!counts) continue
      for (let i = 0; i < 6; i++) r[i] += counts[i]
      r[6] += (b.population * 30) / 365.2425
      const m = d.groundMove
      if (!m) continue
      const to = w.bases[m.to].ownerId
      if (to === f) continue
      const dest = (data[to] ??= Array(9).fill(0))
      r[8] += m.people
      dest[7] += m.people
    }
  }
  for (const f of Object.values(w.factions)) {
    const bases = Object.values(w.bases).filter(
      (b) =>
        b.ownerId === f.id &&
        b.population > 0 &&
        !b.unmanned &&
        b.status !== 'abandoned',
    )
    const p = bases.reduce((s, b) => s + b.population, 0)
    if (!p && !data[f.id]) continue
    const sum = (k) =>
      bases.reduce((s, b) => s + (b.demography?.[k] ?? 0) * b.population, 0) /
      (p || 1)
    const values = data[f.id] ?? Array(9).fill(0)
    const [birth, deaths, war, short, arr, dep, exposure, inbound, outbound] =
      values
    const a = (series[f.id] ??= { name: f.name, color: f.color, rows: [] })
    a.rows.push({
      year,
      p,
      birth,
      death: deaths + war + short,
      war,
      short,
      arr,
      dep,
      exposure,
      inbound,
      outbound,
      elder: sum('elder'),
      adult: sum('adult'),
      transition: sum('transition'),
      stress: sum('stress'),
      ...(process.argv[6] === 'health'
        ? {
            life: sum('lifeExpectancy'),
            healthy: sum('healthyLife'),
            standard: sum('standardMortality') * 1000,
            space: bases.reduce(
              (n, b) => n + (b.kind === 'city' ? 0 : b.population),
              0,
            ),
          }
        : {}),
    })
  }
  data = {}
  if (year % 10 === 0 || year === Number(process.argv[4] || 2226)) {
    writeFileSync(output, JSON.stringify(series))
    console.log(year)
  }
}
