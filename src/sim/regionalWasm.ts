import type { liveWorld } from '../wasm/live'
import { resources } from './core'
import { factoryFor } from './factories'
import { powerRatio } from './operatorMode'
import { numericRow } from './numericRows'
import { rations } from './materialId'
import type { District } from './regionalProduction'

const header = 547,
  siteWords = 544,
  goods = 40
// The in-flight production views must remain attached while each district
// settles. Bound the input journal by a recipe matrix, one emergency line,
// basic meters, client services and a pilot order.
export function distributionReserve(sites: number) {
  const lots = goods * (goods + 2)
  return sites > 1
    ? header + lots * 3 + goods + sites * (siteWords + lots + goods)
    : 0
}

export function distributeDistrict(
  live: ReturnType<typeof liveWorld>,
  d: District,
  minimum: number,
) {
  const { market, sites } = d,
    p = market.plant!,
    c = market.cycles,
    w = p.warrant
  const journal = p.inputLots!,
    orders = p.pilotOrder?.inputs ?? []
  const count = journal.length / 3,
    first = header + journal.length + orders.length
  const stride = siteWords + count + orders.length
  const data = live.ledger(123, first + sites.length * stride, (rows) => {
    rows.set([
      minimum,
      rations,
      market.population,
      sites.length,
      count,
      orders.length,
      p.household ?? 0,
      p.essentialPaid ?? 0,
      p.nutrientBill ?? 0,
      p.privateOrders ?? 0,
      w?.arms ?? 0,
      w?.works ?? 0,
      w?.delivered ?? 0,
      w?.civil ?? 0,
      p.buildGrant ?? 0,
      d.worksTotal,
      d.oxygen,
      c?.oxygenReserve ?? 0,
      c?.oxygenUsed ?? 0,
      c?.oxygenReturned ?? 0,
      p.rations ?? 0,
      p.pilotOrder?.margin ?? 0,
    ])
    let i = 22
    for (const a of [
      d.openingStock,
      d.powerRatio,
      d.capacity,
      p.stock,
      p.made,
      p.used,
      p.spoiled,
      p.target,
      p.plan,
      p.available,
      p.useTrend,
      p.forecast,
      p.unpaid,
    ]) {
      // Unpaid demand often contains only the five basic goods, with a
      // sparse ration entry. Never inherit values from a preceding ledger.
      if (a === p.unpaid || a?.length !== goods)
        for (let k = 0; k < goods; k++) rows[i + k] = a?.[k] ?? 0
      else rows.set(a, i)
      i += 40
    }
    rows.set(d.exposed, i)
    rows.set(journal, header)
    for (let k = 0; k < orders.length; k++)
      rows[header + journal.length + k] = orders[k][1]
    for (let j = 0; j < sites.length; j++) {
      const b = sites[j],
        q = b.plant!,
        a = q.warrant
      const start = first + j * stride
      rows.set(
        [
          b.population,
          q.rations ?? 0,
          Number(!!(a && w && a.owner === w.owner)),
          a?.arms ?? 0,
          a?.works ?? 0,
          d.works[j],
          b.cycles?.oxygenReserve ?? 0,
        ],
        start,
      )
      const at = start + 16
      const address = live.state.address(q.stock)
      const held = live.state.resources(b.stock),
        reserves = live.state.resources(b.reserves)
      rows[start + siteWords - 3] = address
      rows[start + siteWords - 2] = held
      rows[start + siteWords - 1] = reserves
      if (!address) rows.set(q.stock, at)
      rows.set(q.used, at + 40)
      rows.set(q.inputs, at + 80)
      rows.set(d.output[j], at + 120)
      for (let k = 15; k < 40; k++)
        if (d.powerRatio[k])
          rows[at + 160 + k] = powerRatio(b.plots?.[factoryFor(k)!])
      for (let k = 0; k < 5; k++) {
        if (!held) rows[at + k] = b.stock[resources[k]]
        if (!reserves) rows[at + 520 + k] = b.reserves[resources[k]]
      }
    }
  })
  for (let j = 0; j < sites.length; j++) {
    const b = sites[j],
      q = b.plant!
    const start = first + j * stride,
      at = start + 16
    const pilot = p.pilotOrder
    q.pilotOrder = pilot
      ? {
          product: pilot.product,
          margin: data[start + 15],
          inputs: orders.map(([item], k) => [
            item,
            data[start + siteWords + count + k],
          ]),
          since:
            q.pilotOrder?.product === pilot.product
              ? q.pilotOrder.since
              : undefined,
        }
      : undefined
    const lots = (q.inputLots ??= [])
    let length = 0
    for (let k = 0; k < 5; k++) {
      if (q.inputs[k] > 0) {
        lots[length++] = 1
        lots[length++] = k
        lots[length++] = q.inputs[k]
      }
      if (!data[start + siteWords - 2]) b.stock[resources[k]] = data[at + k]
    }
    for (let k = 0; k < count; k++) {
      const volume = data[start + siteWords + k]
      if (!(volume > 0)) continue
      lots[length++] = journal[3 * k]
      lots[length++] = journal[3 * k + 1]
      lots[length++] = volume
    }
    lots.length = length
    const trend = (q.useTrend ??= numericRow(40)),
      forecast = (q.forecast ??= numericRow(40)),
      unpaid = (q.unpaid ??= numericRow(40)),
      spoiled = (q.spoiled ??= numericRow(40)),
      plan = (q.plan ??= numericRow(40)),
      available = (q.available ??= numericRow(40)),
      sale = (q.salePrice ??= numericRow(40)),
      direct = (q.stockFreight ??= numericRow(40)),
      freight = (q.freight ??= numericRow(40))
    if (p.quality) q.quality ??= Array(40).fill(1)
    if (p.outputGrade) q.outputGrade ??= Array(40).fill(1)
    const resident = data[start + siteWords - 3]
    for (let k = 0; k < 40; k++) {
      const i = at + k
      if (!resident) q.stock[k] = data[i]
      q.used[k] = data[i + 40]
      q.inputs[k] = data[i + 80]
      trend[k] = data[i + 400]
      forecast[k] = data[i + 440]
      unpaid[k] = data[i + 480]
      if (k < 5) continue
      q.made[k] = data[i + 200]
      spoiled[k] = data[i + 240]
      q.target[k] = data[i + 280]
      plan[k] = data[i + 320]
      available[k] = data[i + 360]
      q.price[k] = p.price[k]
      q.halted![k] = p.halted![k] || !d.output[j][k]
      sale[k] = p.salePrice![k]
      q.unitCost![k] = p.unitCost![k]
      q.productionCost![k] = p.productionCost![k]
      q.productionFreight![k] = p.productionFreight![k]
      q.embeddedFreight![k] = p.embeddedFreight![k]
      direct[k] = p.stockFreight![k]
      freight[k] = p.freight![k]
      if (p.quality) q.quality![k] = p.quality[k]
      if (p.outputGrade) q.outputGrade![k] = p.outputGrade[k]
    }
    q.welfare = p.welfare
    q.robotBid = p.robotBid
    q.household = data[start + 7]
    q.essentialPaid = data[start + 8]
    q.nutrientBill = data[start + 9]
    q.privateOrders = data[start + 10]
    q.publicOrders = data[start + 11]
    q.buildGrant = data[start + 12]
    if (q.warrant && data[start + 2]) {
      q.warrant.delivered = data[start + 3]
      q.warrant.civil = data[start + 4]
    }
    if (c && b.cycles) {
      b.cycles.oxygenReserve = data[start + 6]
      b.cycles.oxygenUsed = data[start + 13]
      b.cycles.oxygenReturned = data[start + 14]
      b.cycles.oxygenCoverage = c.oxygenCoverage
      b.cycles.fertilizer = c.fertilizer
    }
    b.buildMethod = market.buildMethod
    q.glassBoards = p.glassBoards
  }
}
