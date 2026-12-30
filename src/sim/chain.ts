import { engine } from '../wasm/engine'
import { YEAR } from './core'
import { serviceIndustry } from '../data/industries'
import { baseRent, housingOutput } from './housing'
import { infrastructurePrice } from './infrastructure'
import { services } from './services'
import { consumerIndex } from './cpi'
import type { Base, World } from './types'

// Annual chain-linked volumes (Laspeyres). A year's quantities are valued at
// the world's average prices of the year before, then linked to the opening
// level. A fixed basket would keep giving an industry the weight it had
// centuries ago, however cheap its output has become since.
// Prices are common to all countries. Figures stay additive, and the swings of
// a single country's prices do not pile up in its series.
export type Chain = {
  // Average prices of the previous twelve closings: 40 outputs, 40 inputs,
  // 8 services, research, trade, local infrastructure and housing.
  price: number[]
  // Opening-price value of one unit of money at those prices.
  factor: number
  months: number
  // This year's quality-adjusted quantities, and what they were worth.
  volume: number[]
  value: number[]
}
const goods = 40,
  service = 2 * goods,
  research = service + services.length,
  trade = research + 1,
  infrastructure = trade + 1,
  housing = infrastructure + 1,
  size = housing + 1
export const tradeIndex = trade,
  infrastructureIndex = infrastructure
const zeros = () => Array<number>(size).fill(0)

export function chainOf(w: World): Chain {
  const c = (w.chain ??= {
    price: [
      ...w.basePrices!,
      ...w.basePrices!,
      ...w.serviceBasePrices!,
      1,
      1,
      infrastructurePrice,
      baseRent,
    ],
    factor: 1,
    months: 0,
    volume: zeros(),
    value: zeros(),
  })
  // Older saves may lack one or both of the last two industries.
  while (c.price.length < size) {
    const initial =
      c.price.length === infrastructure
        ? infrastructurePrice
        : c.price.length === housing
          ? baseRent
          : 1
    c.price.push(initial / c.factor)
    c.volume.push(0)
    c.value.push(0)
  }
  return c
}
// Opening-price value of one unit of each good, service and research.
export function realPrices(w: World) {
  const { price, factor } = chainOf(w)
  const real = price.map((v) => v * factor)
  return {
    output: real.slice(0, goods),
    input: real.slice(goods, service),
    service: real.slice(service, research),
    research: real[research],
    trade: real[trade],
    infrastructure: real[infrastructure],
    housing: real[housing],
  }
}

const annual = YEAR / 30

// The industry ledger needs the same adjusted output as the price chain.
// Post once, returning the gross volume before intermediate consumption.
export function recordGood(
  c: Chain,
  b: Base,
  i: number,
  prices?: ReturnType<typeof realPrices>,
) {
  const p = b.plant!
  const made = p.made[i],
    used = p.inputs[i]
  if (made === 0 && used === 0) return 0
  const output = made * (p.outputGrade?.[i] ?? 1)
  const input = used * (p.inputGrade?.[i] ?? 1)
  const value = made * p.price[i]
  const cost = used * p.price[i]
  c.volume[i] += output
  c.value[i] += value
  c.volume[goods + i] += input
  c.value[goods + i] += cost
  const account = b.accounts
  if (!account || !prices) return 0
  const real = output * prices.output[i]
  account.real += (real - input * prices.input[i]) * annual
  account.gross += value * annual
  account.intermediate += cost * annual
  return real
}

// The full closing records sector output and receipts in this same pass.
// Standalone valuation leaves the operating and business ledgers untouched.
export function recordServices(
  c: Chain,
  b: Base,
  index: number,
  prices?: ReturnType<typeof realPrices>,
  closing?: { output: number; knowledge: number; service: number },
  rent = housingOutput(b),
) {
  const account = b.accounts
  let volume = 0
  if (b.serviceMarket)
    for (let i = 0; i < services.length; i++) {
      const name = services[i]
      const m = b.serviceMarket[name]
      const local = m.served - m.remoteIn
      const served = (local + m.remoteOut) * (m.quality ?? 1)
      const buyers = m.clients
      const receipts = local * m.price + m.remoteIncome + (buyers?.sales ?? 0)
      c.volume[service + i] += served + (buyers?.supplied ?? 0) - (buyers?.received ?? 0)
      c.value[service + i] += receipts - (buyers?.bought ?? 0)
      if (!account || !prices) continue
      const price = prices.service[i]
      const real = served * price
      if (buyers) volume += (buyers.supplied - buyers.received) * price
      volume += real
      account.exports += (m.exports ?? 0) * annual
      account.imports += (m.imports ?? 0) * annual
      if (!closing) continue
      const sector = serviceIndustry[i]
      const sectors = account.sectors!
      // Intermediate services are deducted from manufacturing. Keep the
      // gross supply and the other sector's purchase as distinct entries.
      if (buyers) {
        sectors[sector] += buyers.supplied * price
        sectors[3] -= buyers.received * price
      }
      sectors[sector] += real
      closing.output += receipts
      const x = b.businesses?.[name]
      const net = receipts - (x?.clientCost ?? 0)
      if (sector === 6 || sector === 8 || sector === 9) closing.knowledge += net
      else closing.service += net
      if (x) x.valueAdded! += receipts
    }
  // Private slots are intermediate purchases at the same local price.
  if (b.housing) {
    c.volume[housing] += b.housing.units
    c.value[housing] += rent
  }
  const x = b.infrastructure
  if (x) {
    c.volume[infrastructure] += x.publicUnits
    c.value[infrastructure] += x.publicCost
  }
  const spent = b.academy?.spent ?? 0
  c.volume[research] += (spent * 100) / (index || 100)
  c.value[research] += spent
  return volume + ((prices?.research ?? 1) * spent * 100) / (index || 100)
}

// Standalone valuation, without a national income or inventory close.
export function recordVolumes(
  w: World,
  b: Base,
  index = consumerIndex(b),
  prices?: ReturnType<typeof realPrices>,
) {
  const c = chainOf(w)
  for (let i = 0; i < goods; i++) recordGood(c, b, i, prices)
  return recordServices(c, b, index, prices)
}

// After twelve closings, move to the average prices of the year just ended.
// The new factor values that year the same as the old prices did, so the
// series has no step.
export function linkYear(w: World) {
  const c = w.chain
  if (!c || ++c.months < 12) return
  if (engine?.world) {
    const out = engine.world.run(
      34,
      [...c.price, ...c.volume, ...c.value, c.factor],
      size + 1,
    )
    for (let i = 0; i < size; i++) c.price[i] = out[i]
    c.factor = out[size]
    c.months = 0
    c.volume = zeros()
    c.value = zeros()
    return
  }
  let real = 0,
    nominal = 0,
    used = 0,
    bought = 0
  for (let i = 0; i < size; i++) {
    const volume = c.volume[i] * c.price[i] * c.factor
    if (i >= goods && i < service) {
      used += volume
      bought += c.value[i]
    } else {
      real += volume
      nominal += c.value[i]
    }
  }
  const link = (real - used) / (nominal - bought)
  if (link > 0 && Number.isFinite(link)) {
    for (let i = 0; i < size; i++)
      c.price[i] =
        c.volume[i] > 0 && c.value[i] > 0
          ? c.value[i] / c.volume[i]
          : // Not traded this year. Its price moves with the general level.
            (c.price[i] * c.factor) / link
    c.factor = link
  }
  c.months = 0
  c.volume = zeros()
  c.value = zeros()
}
