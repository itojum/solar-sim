import type { liveWorld } from '../wasm/live'
import type { District } from './regionalProduction'
import { resources } from './core'
import { installed } from './industry'
import { materialOrders } from './facilities'

const header = 48,
  width = 772,
  goods = 40
// The first city row becomes the whole district. Skip temporary arrays and
// copy contiguous plant columns directly into the common production scratch.
export function aggregateDistricts(
  live: ReturnType<typeof liveWorld>,
  districts: District[],
  minimum: number,
) {
  if (!districts.length) return
  let words = 0
  const sizes = districts.map(({ sites }) => {
    let n = 0
    for (const b of sites) n = Math.max(n, b.facilities.length)
    words += header + (width + n) * sites.length
    return n
  })
  const result = live.ledger(142, words, (rows) => {
    let i = 0
    for (const [j, d] of districts.entries()) {
      const { market: m, sites } = d,
        p = m.plant!
      const names = new Set<string>()
      p.glassBoards = sites[0].plant!.glassBoards
      rows[i] = sites.length
      rows[i + 1] = sizes[j]
      rows[i + 2] = minimum
      i += header
      for (const [k, b] of sites.entries()) {
        const q = b.plant!,
          grant = q.warrant?.owner === b.ownerId ? q.warrant : undefined
        d.works[k] = materialOrders(b)
        rows.set(
          [
            b.population,
            installed(b),
            b.capacity,
            b.growth,
            b.visitors ?? 0,
            b.damage,
            b.maintenancePaid ?? 1,
            b.normalEnergy,
            b.merchants ?? 0,
            b.cycles?.oxygenReserve ?? 0,
            b.cycles?.oxygenUsed ?? 0,
            q.welfare,
            q.rations ?? 0,
            q.resinDays ?? Infinity,
            Number(!!grant),
            grant?.works ?? 0,
            grant?.arms ?? 0,
            d.works[k],
            Number(!!q.quality),
          ],
          i,
        )
        i += 19
        const stores = [b.stock, b.reserves, b.balance]
        const meters = stores.map((x) => live.state.resources(x))
        const resourcesByType = [...stores, b.maintenance, b.industrialInputs]
        for (const [index, store] of resourcesByType.entries()) {
          if (meters[index]) i += resources.length
          else for (const r of resources) rows[i++] = store?.[r] ?? 0
        }
        // The first book doubles as the district result. Leave its inline
        // columns in place even when Zig reads the city directly.
        const refs = [
          live.state.address(q.stock),
          live.state.address(q.price),
          live.state.address(q.unitCost),
          live.state.address(q.embeddedFreight),
          live.state.address(q.stockFreight),
        ]
        for (const a of [
          refs[0] || q.stock,
          q.made,
          q.used,
          q.inputs,
          q.target,
          q.useTrend,
          q.spoiled,
          refs[1] || q.price,
          q.productionCost,
          q.productionFreight,
          q.freight,
          q.inquiries,
          q.netback,
          refs[2] || q.unitCost,
          refs[3] || q.embeddedFreight,
          refs[4] || q.stockFreight,
          q.quality,
          b.supplyOrders,
        ]) {
          if (typeof a === 'number') {
            i += goods
            continue
          }
          if (!a) rows.fill(0, i, i + goods)
          else if (
            a.length === goods &&
            a !== q.quality &&
            a !== b.supplyOrders
          )
            rows.set(a, i)
          else
            for (let n = 0; n < goods; n++)
              rows[i + n] = a[n] ?? (a === q.quality ? 1 : 0)
          i += goods
        }
        // Ungraded lots enter the weighted grade as one.
        if (!q.quality) rows.fill(1, i - 2 * goods, i - goods)
        rows.set(refs, i)
        i += refs.length
        rows.set(meters, i)
        i += meters.length
        for (let n = 0; n < sizes[j]; n++) {
          const x = b.facilities[n]
          if (x && !m.facilities[n])
            m.facilities[n] = { type: x.type, level: 0 }
          rows[i++] = x?.level ?? 0
        }
        for (const name of b.factories ?? []) names.add(name)
        for (const name in b.equipment) m.equipment![name] ??= b.equipment[name]
        for (const key in q.prospects) {
          const n = Number(key),
            bid = q.prospects[n],
            offers = (p.prospects ??= {})
          if (!offers[n] || offers[n].price < bid.price) offers[n] = bid
        }
      }
      m.factories = [...names]
    }
  })
  let start = 0
  for (const [j, d] of districts.entries()) {
    const { market: m, sites } = d,
      p = m.plant!
    for (let k = 0; k < 5; k++) d.exposed[k] = result[start + 3 + k]
    d.weight.set(result.subarray(start + 8, start + header))
    let i = start + header
    m.population = result[i++]
    m.industry = result[i++]
    m.capacity = result[i++]
    m.growth = result[i++]
    m.visitors = result[i++]
    m.damage = result[i++]
    m.maintenancePaid = result[i++]
    m.normalEnergy = result[i++]
    m.merchants = result[i++]
    d.oxygen = result[i++]
    if (m.cycles) {
      m.cycles.oxygenReserve = d.oxygen
      m.cycles.oxygenUsed = result[i]
    }
    i++
    p.welfare = result[i++]
    p.rations = result[i++]
    p.resinDays = result[i] === Infinity ? undefined : result[i]
    i++
    if (result[i])
      p.warrant = {
        owner: m.ownerId,
        works: result[i + 1],
        arms: result[i + 2],
      }
    i += 3
    d.worksTotal = result[i++]
    if (result[i++]) p.quality = Array<number>(goods)
    for (const store of [
      m.stock,
      m.reserves,
      m.balance,
      m.maintenance!,
      m.industrialInputs!,
    ])
      for (const r of resources) store[r] = result[i++]
    for (const a of [
      p.stock,
      p.made,
      p.used,
      p.inputs,
      p.target,
      p.useTrend,
      p.spoiled,
      p.price,
      p.productionCost,
      p.productionFreight,
      p.freight,
      p.inquiries,
      p.netback,
      p.unitCost,
      p.embeddedFreight,
      p.stockFreight,
      p.quality,
      m.supplyOrders,
    ]) {
      if (a) for (let k = 0; k < goods; k++) a[k] = result[i + k]
      i += goods
    }
    i += 8 // resident addresses
    for (let k = 0; k < sizes[j]; k++)
      if (m.facilities[k]) m.facilities[k].level = result[i + k]
    for (let k = 0; k < goods; k++)
      d.openingStock[k] = k < 5 ? m.stock[resources[k]] : p.stock[k]
    start += header + (width + sizes[j]) * sites.length
  }
}
