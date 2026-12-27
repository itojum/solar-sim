// Revalue complete 12-closing baskets without feeding alternate prices into the AI.
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { START_DAY, YEAR } from '../src/sim/core'
import { step } from '../src/sim/index'
import { layOutWorld } from '../src/sim/shapes'
import { chainOf, tradeIndex } from '../src/sim/chain'
import { worldCpi } from '../src/sim/cpi'
import type { Save } from '../src/worker/types'
import type { World } from '../src/sim/types'

function study(w: World) {
  layOutWorld(w)
  const year = Math.round((w.day - START_DAY) / YEAR)
  // Skip the partial link year. Keep references to the completed basket:
  // linkYear replaces the arrays at the twelfth closing.
  if (!w.chain || !w.basePrices || !w.serviceBasePrices || !w.usdPerCr)
    throw Error('Expected a calibrated save with a chain year')
  while (w.chain.months) step(w)
  const { price, factor, volume, value } = chainOf(w)
  const prior = price.map((p) => p * factor)
  const base = w.basePrices
  const fixed = [...base, ...base, ...w.serviceBasePrices, 1, 1]
  let nominal = 0,
    real = 0,
    cpi = 0,
    visits = 0
  const start = w.accountsDay
  for (let i = 0; i < 12; i++) {
    do step(w)
    while (w.accountsDay !== w.day)
    for (const a of Object.values(w.bodyAccounts!)) {
      nominal += a.gdp / 12
      real += a.real / 12
    }
    cpi += (worldCpi(w) ?? NaN) / 12
    for (const b of Object.values(w.bases)) {
      const m = b.serviceMarket?.医療
      if (b.status !== 'abandoned' && b.plant && m)
        visits += m.served - m.remoteIn + m.remoteOut
    }
  }
  const n = base.length
  const annual = YEAR / 360
  const net = (v: number[], from = 0, to = v.length) =>
    v
      .slice(from, to)
      .reduce(
        (sum, x, i) => sum + (i + from >= n && i + from < 2 * n ? -x : x),
        0,
      ) * annual
  const revalue = (p: number[]) => volume.map((q, i) => q * p[i])
  const linked = revalue(prior)
  const delta = value.map((v, i) => v - linked[i])
  const check = (a: number, b: number) => {
    if (!Number.isFinite(a - b) || Math.abs(a - b) > 1e-7 * Math.abs(b))
      throw Error(`${w.seed} year ${year}: ${a} != ${b}`)
  }
  check(net(value), nominal)
  check(net(linked), real)
  const cr = w.usdPerCr
  const scale = cr / 1e12
  return {
    seed: w.seed,
    year,
    start,
    end: w.day,
    nominal: nominal * scale,
    real: real * scale,
    fixed: net(revalue(fixed)) * scale,
    deflator: (100 * nominal) / real,
    cpi,
    goodsGap: net(delta, 0, 2 * n) * scale,
    servicesGap: net(delta, 2 * n, tradeIndex - 1) * scale,
    researchTradeGap: net(delta, tradeIndex - 1) * scale,
    energyUnits: volume[2] * annual,
    energyPriceCr: (value[2] * cr) / volume[2],
    visits,
    healthVolume: volume[2 * n],
    visitPriceCr: (value[2 * n] * cr) / visits,
    healthPriceCr: (value[2 * n] * cr) / volume[2 * n],
    linkError: net(revalue(price.map((p) => p * w.chain!.factor))) / real - 1,
  }
}
// Cross-check the reported collapse of a large city against recorded populations.
function cities({ world, series }: Save) {
  const sample = (year: number) =>
    series.findLast((s) => s.day <= START_DAY + YEAR * year && s.basePopulation)
  const at100 = sample(100),
    at160 = sample(160)
  if (
    !at100 ||
    !at160 ||
    world.seed !== 0 ||
    world.day < START_DAY + 200 * YEAR
  )
    return
  return Object.values(world.bases)
    .filter((b) => b.kind === 'city')
    .map((b) => ({
      name: b.name,
      at100: at100.basePopulation?.[b.id],
      at160: at160.basePopulation?.[b.id],
    }))
}
for (const file of process.argv.slice(2)) {
  const save: Save = JSON.parse(gunzipSync(readFileSync(file)))
  console.log(JSON.stringify({ cities: cities(save), ...study(save.world) }))
}
