// Inspect completed 12-closing windows without changing the simulation.
// Run from the repository root as described in docs/history/gdp-prices.md.
import { createWorld, step } from '../src/sim'
import { YEAR } from '../src/sim/core'
import { worldCpi } from '../src/sim/cpi'
import { products } from '../src/sim/products'

const seed = Number(process.argv[2] ?? 2026)
const years = Number(process.argv[3] ?? 100)
const w = createWorld(seed)
const trillion = (w.usdPerCr ?? 1) / 1e12
const count = products.length
console.log(
  'year,nominal,real,deflator,cpi,goodsGap,servicesGap,researchGap,tradeGap',
)
for (let year = 1; year <= years; year++) {
  let nominal = 0,
    real = 0,
    cpi = 0
  // linkYear replaces the accumulators at closing 12. Retain references
  // to that year's totals and copy the prices before they roll over.
  for (let month = 1; month <= 12; month++) {
    const chain = w.chain
    const prices = month === 12 && chain?.price.map((p) => p * chain.factor)
    const volume = chain?.volume,
      value = chain?.value
    for (let day = 0; day < 30; day++) step(w)
    for (const account of Object.values(w.bodyAccounts!)) {
      nominal += account.gdp / 12
      real += account.real / 12
    }
    cpi += worldCpi(w)! / 12
    if (month !== 12) continue
    if (!prices || !volume || !value || w.chain?.months !== 0)
      throw Error('連鎖価格の更新期と集計期間が一致しません')
    const gaps = [0, 0, 0, 0]
    for (let i = 0; i < value.length; i++) {
      const group =
        i < 2 * count
          ? 0
          : i < value.length - 2
            ? 1
            : i === value.length - 2
              ? 2
              : 3
      const sign = i >= count && i < 2 * count ? -1 : 1
      gaps[group] += (sign * (value[i] - volume[i] * prices[i]) * YEAR) / 360
    }
    const residual = nominal - real - gaps.reduce((a, b) => a + b, 0)
    if (!Number.isFinite(residual) || Math.abs(residual) > nominal * 1e-8)
      throw Error('GDP差額と内訳が一致しません ' + year + '年目 ' + residual)
    const row = [
      nominal * trillion,
      real * trillion,
      (100 * nominal) / real,
      cpi,
      ...gaps.map((g) => g * trillion),
    ]
    console.log([year, ...row.map((n) => n.toFixed(3))].join(','))
  }
}
