// Compare the same observation each year, even after recordClosing thins history.
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

function total(bodies) {
  return Object.values(bodies).reduce((sum, v) => sum + v, 0)
}

function declines(values) {
  let comparisons = 0,
    falls = 0,
    run = 0,
    longest = 0
  for (const [year, value] of values) {
    const previous = values.get(year - 1)
    if (previous != null) comparisons++
    if (previous != null && value < previous) {
      falls++
      longest = Math.max(longest, ++run)
    } else run = 0
  }
  return { comparisons, falls, longest }
}

for (const file of process.argv.slice(2)) {
  const { series, world } = JSON.parse(gunzipSync(readFileSync(file)))
  const yearOf = (day) =>
    new Date(946728000000 + day * 86400000).getUTCFullYear()
  const opening = yearOf(series[0].day)
  const cpi = new Map(),
    deflator = new Map()
  for (const sample of series) {
    if (!sample.closing) continue
    const year = yearOf(sample.day)
    if (year <= opening) continue
    if (!cpi.has(year) && sample.cpi?.world > 0) cpi.set(year, sample.cpi.world)
    if (!deflator.has(year) && sample.gdp && sample.realGdp) {
      const nominal = total(sample.gdp.body),
        real = total(sample.realGdp.body)
      if (nominal > 0 && real > 0) deflator.set(year, (100 * nominal) / real)
    }
  }
  console.log(
    JSON.stringify({
      file,
      seed: world.seed,
      cpi: declines(cpi),
      deflator: declines(deflator),
    }),
  )
}
