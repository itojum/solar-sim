// Compare the same observation each year, even after recordClosing thins history.
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

function total(bodies) {
  return Object.values(bodies).reduce((sum, v) => sum + v, 0)
}

function declines(values) {
  const rates = []
  let comparisons = 0,
    falls = 0,
    run = 0,
    longest = 0
  for (const [year, value] of values) {
    const previous = values.get(year - 1)
    if (previous != null) {
      comparisons++
      rates.push(100 * (value / previous - 1))
    }
    if (previous != null && value < previous) {
      falls++
      longest = Math.max(longest, ++run)
    } else run = 0
  }
  rates.sort((a, b) => a - b)
  const mid = Math.floor(rates.length / 2)
  const medianPct =
    rates.length % 2 ? rates[mid] : (rates[mid - 1] + rates[mid]) / 2
  return { comparisons, falls, longest, medianPct }
}

for (const file of process.argv.slice(2)) {
  const { series, world } = JSON.parse(gunzipSync(readFileSync(file)))
  const yearOf = (day) =>
    new Date(946728000000 + day * 86400000).getUTCFullYear()
  const opening = yearOf(series[0].day)
  const annual = new Map(),
    cpi = new Map(),
    deflator = new Map()
  for (const sample of series) {
    if (!sample.closing) continue
    const year = yearOf(sample.day)
    if (year <= opening) continue
    if (!cpi.has(year) && sample.cpi?.world > 0) {
      cpi.set(year, sample.cpi.world)
      annual.set(year, sample.cpi)
    }
    if (!deflator.has(year) && sample.gdp && sample.realGdp) {
      const nominal = total(sample.gdp.body),
        real = total(sample.realGdp.body)
      if (nominal > 0 && real > 0) deflator.set(year, (100 * nominal) / real)
    }
  }
  let both = 0,
    lowest,
    highest
  for (const [year, prices] of annual) {
    const previous = annual.get(year - 1)
    if (!previous) continue
    const changes = []
    for (const id in world.factions) {
      if (!(prices[id] > 0 && previous[id] > 0)) continue
      const pct = 100 * (prices[id] / previous[id] - 1)
      changes.push(pct)
      if (!lowest || pct < lowest.pct) lowest = { year, id, pct }
      if (!highest || pct > highest.pct) highest = { year, id, pct }
    }
    if (Math.min(...changes) < 0 && Math.max(...changes) > 0) both++
  }
  console.log(
    JSON.stringify({
      file,
      seed: world.seed,
      countries: { mixedYears: both, lowest, highest },
      cpi: declines(cpi),
      deflator: declines(deflator),
    }),
  )
}
