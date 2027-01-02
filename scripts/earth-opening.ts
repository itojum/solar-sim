// node_modules/.bin/rolldown scripts/earth-opening.ts -f esm -o /tmp/earth-opening.mjs
// node /tmp/earth-opening.mjs 2026
import { earthCountries } from '../src/data/earthCountries'
import { createWorld, resources, resourceNames } from '../src/sim'

const seed = Number(process.argv[2] ?? 2026)
const w = createWorld(seed, 'countries')
console.log(
  '| 国 | 目標（百万ドル） | 初期GDP（百万ドル換算） | 誤差 | 失業率 | 在庫が最も少ない資源（対備蓄目標） |',
)
console.log('|---|---:|---:|---:|---:|---|')
for (const c of earthCountries) {
  const f = Object.values(w.factions).find((f) => f.countryId === c.id)!
  const g = (f.accounts!.gdp * w.usdPerCr!) / 1e6
  const cities = Object.values(w.bases).filter(
    (b) => b.ownerId === f.id && b.kind === 'city',
  )
  const force = cities.reduce((s, b) => s + (b.labor?.force ?? 0), 0)
  const jobless = cities.reduce((s, b) => s + (b.labor?.unemployed ?? 0), 0)
  const rows = resources
    .map((r) => {
      const reserve = cities.reduce((s, b) => s + b.reserves[r], 0)
      const stock = cities.reduce((s, b) => s + b.stock[r], 0)
      return { r, ratio: reserve ? stock / reserve : Infinity }
    })
    .sort((a, b) => a.ratio - b.ratio)
  const { r, ratio } = rows[0]
  const pct = (x: number) => (x * 100).toFixed(1) + '%'
  console.log(
    [
      '',
      c.name,
      c.gdpMillion,
      Math.round(g),
      pct(g / c.gdpMillion - 1),
      force ? pct(jobless / force) : '—',
      ratio < 1 ? resourceNames[r] + ' ' + pct(ratio) : '—',
      '',
    ].join('|'),
  )
}
