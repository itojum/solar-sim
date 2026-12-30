import { engine } from '../wasm/engine'
import { agreementRows, type Entry } from './agreements'
import { resources } from './core'
import { portOutput } from './monthlyPorts'
import type { TariffPlan } from './monthlyTariff'
import { agreementBand } from './tariff'
import type { Base, World } from './types'

type Monthly = NonNullable<typeof engine>['production']
type Area = { b: Base; district?: { sites: Base[] }; tasks?: { operating?: { ports: Float64Array } } }
export type AgreementPlan = NonNullable<ReturnType<typeof prepareAgreements>>
export type Review = NonNullable<ReturnType<AgreementPlan['consume']>>
const width = 20
export function agreementWords(w: World) {
  const count = agreementRows(w)?.length ?? 0
  return count ? 2 + width * count : 0
}

function flags({ from, to, agreement: a }: Entry) {
  if (a.state === '終了') return 0
  if (!from || !to || from.ownerId !== a.seller || to.ownerId !== a.buyer ||
      from.status === 'abandoned' || to.status === 'abandoned') return 1
  const local = from.bodyId === to.bodyId && !from.ring && !to.ring
  return (local ? 3 : 2) + (from.blockade || to.blockade ? 4 : 0) + (a.reprice ? 8 : 0)
}

// Reuse the regional production outputs and the export control tables.
// Prices, inventories and balances move during clearing. None of them is
// needed to compute lineDemand, nor do we predict which bids will succeed.
export function prepareAgreements(
  w: World, batches: Area[], monthly: Monthly, scratchStart: number, tariffs: TariffPlan,
) {
  const index = agreementRows(w)
  if (!index?.length) return
  const data = monthly.allocate(2 + width * index.length)
  const scratch = new Float64Array(data.buffer, scratchStart, (data.byteOffset - scratchStart) / 8)
  const ports = new Map<Base, number>()
  for (const { b, district, tasks } of batches) {
    const table = tasks?.operating?.ports
    if (!table) continue
    const start = (table.byteOffset - scratchStart) / 8
    if (district) {
      for (let j = 0; j < district.sites.length; j++)
        ports.set(district.sites[j], start + portOutput(j, 0))
    } else ports.set(b, start + portOutput(0, 0))
  }
  const stride = portOutput(0, 1) - portOutput(0, 0)
  function output(to: Base, item: number) {
    const base = ports.get(to)
    return base === undefined ? -1 : base + item * stride
  }
  const bands = new Map<string, Map<string, { band: number, offset: number }>>()
  function control(seller: string, buyer: string, item: number) {
    let sellers = bands.get(buyer)
    if (!sellers) bands.set(buyer, sellers = new Map())
    let rates = sellers.get(seller)
    if (!rates) {
      const band = agreementBand(w, seller, buyer)
      rates = { band, offset: tariffs.controlOffset(buyer, band) }
      sellers.set(seller, rates)
    }
    return rates.offset < 0 ? -1 : rates.offset + item
  }
  const day = w.day, run = monthly.runs + 1
  data[0] = day
  data[1] = 0
  let k = 2
  for (const entry of index) {
    const { agreement: a, to } = entry
    const kind = flags(entry)
    entry.monthly = k
    data[k] = kind
    data[k + 1] = kind ? a.expires : a.ended ?? a.expires
    data[k + 2] = a.inTransit
    data[k + 3] = a.delivered - (a.fulfilledAtRenewal ?? 0)
    data[k + 4] = a.next
    data[k + 5] = a.misses
    data[k + 6] = a.quantity
    data[k + 7] = a.interval
    data[k + 8] = kind >= 2 && a.item < 5 ? to.balance[resources[a.item]] : 0
    data[k + 9] = kind >= 2 ? output(to, a.item) : -1
    data[k + 10] = kind >= 2 ? control(a.seller, a.buyer, a.item) : -1
    const source = (kind & 3) === 3 && a.next <= day && a.item >= 5 ? output(entry.from, a.item) : -1
    data[k + 16] = source < 0 ? 0 : a.seller === a.buyer ? source : -source
    data[k + 17] = a.unitPrice
    k += width
  }

  function demandCurrent({ agreement: a, to }: Entry, at: number) {
    const p = to.plant, j = data[at + 9]
    return p && j >= 0 && j === output(to, a.item) &&
      scratch[j] === p.made[a.item] && scratch[j + 1] === p.used[a.item] &&
      (a.item >= 5 || data[at + 8] === to.balance[resources[a.item]])
  }

  // Only a maturity decision depends on this period's actual consumption.
  function review(entry: Entry) {
    const { agreement: a, monthly: at } = entry
    if (!at || data[at] !== flags(entry)) return 0
    if (!data[at]) return data[at + 1] === (a.ended ?? a.expires) && data[at + 2] === a.inTransit ? at : 0
    if (data[at] === 1) return at
    if (data[at + 10] === -1 || data[at + 10] !== control(a.seller, a.buyer, a.item) ||
        data[at + 1] !== a.expires || data[at + 4] !== a.next || data[at + 5] !== a.misses) return 0
    if (day >= a.expires && (data[at + 2] !== a.inTransit ||
        data[at + 3] !== a.delivered - (a.fulfilledAtRenewal ?? 0) || !demandCurrent(entry, at))) return 0
    return at
  }

  // Clearing may have signed a new contract, reset a delivery schedule or
  // renegotiated the lot. Use the second forecast only after a confirmed lot.
  function order(entry: Entry) {
    const { agreement: a, from, to, monthly: at } = entry
    if (!at || data[at] < 2 || data[at + 10] < 0 || data[at + 11] === 2 ||
        data[at + 11] === 3 || data[at + 11] === 5 ||
        !!(data[at] & 4) !== !!(from.blockade || to.blockade) ||
        data[at + 6] !== a.quantity || data[at + 7] !== a.interval || !demandCurrent(entry, at)) return 0
    if (a.next > day && a.misses === 0 && !a.reprice) return at + 15
    return data[at + 4] === a.next && data[at + 5] === a.misses &&
      (!!(data[at] & 8) || data[at + 11] === 6) === !!a.reprice ? at + 14 : 0
  }
  function current(world: World) {
    return world === w && day === w.day && engine?.production === monthly &&
      monthly.runs === run && data.buffer === engine.memory.buffer &&
      data[1] === 1 && index === agreementRows(w)
  }
  function quotes(world: World) {
    if (current(world)) return { data, duties: tariffs.data }
  }
  let consumed = false
  function consume(world: World) {
    if (consumed) return
    consumed = true
    if (!current(world)) return
    for (const [buyer, sellers] of bands)
      for (const [seller, { band }] of sellers)
        if (band !== agreementBand(w, seller, buyer)) return
    return { data, review, order, quotes }
  }
  return { data, consume }
}
