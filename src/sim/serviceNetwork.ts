import * as jobFields from './workplaceColumns'
import type { liveWorld } from '../wasm/live'
import { sharedNetwork, type SharedShop } from './servicePayWasm'
import { serviceRoutes } from './serviceRoutes'
import { insuredShare } from './insurance'
import type { Service } from './services'
import type { Base, World } from './types'

// Matrix dimensions are unique countries and bodies, never port pairs.
export function allocateNetwork(
  live: ReturnType<typeof liveWorld>,
  sites: Base[],
  w: World | undefined,
  names: readonly Service[],
  supply: (b: Base, k: Service, shared: boolean) => [number, number],
) {
  const active: Base[] = []
  for (const b of sites) {
    b.serviceSales = 0
    if (b.insurance) b.insurance.payouts = 0
    if (
      !b.serviceMarket ||
      b.unmanned ||
      b.status === 'abandoned' ||
      !b.labor ||
      !b.businesses
    ) {
      b.serviceMarket = undefined
      continue
    }
    active.push(b)
  }
  if (!active.length) return
  const { countries, bodies, links } = serviceRoutes(active, w)
  const start = 3 + links.length
  const shops: SharedShop[] = []
  for (const b of active) {
    for (const name of names) {
      const p = b.plots?.[name],
        x = b.businesses![name]
      if (x && jobFields.state(x) !== '閉鎖' && p?.item === -1 && p.lots.length >= 2)
        shops.push({ p, x })
    }
  }
  let next = 0
  const data = sharedNetwork(live, shops, start + active.length * 198, (r) => {
    r.set([countries.size, bodies.size, +!!w])
    r.set(links, 3)
    let i = start
    for (const b of active) {
      const power = b.stock.energy > 0
      r[i] = countries.get(b.ownerId)!
      r[i + 1] = bodies.get(b.bodyId)!
      r[i + 2] = +(power && !b.blockade)
      r[i + 3] = +power
      r[i + 4] = b.damage
      r[i + 5] = b.serviceDemand ?? 0
      r[i + 6] = insuredShare(b)
      r[i + 7] = b.academy?.researchers ? (b.academy.spent ?? 0) : 0
      r[i + 8] = 0
      r[i + 9] = 0
      i += 10
      for (const name of names) {
        const m = b.serviceMarket![name],
          c = m.clients
        // Host scratch follows all site rows, so record the staff slot
        // while packing the network, without counting scratch as site data.
        const joint =
          next < shops.length && shops[next].x === b.businesses![name]
        if (joint) shops[next++].offset = i + 6
        const [staff, output] = supply(b, name, joint)
        r[i] = m.orders
        r[i + 1] = m.need
        r[i + 2] = m.price
        r[i + 3] = m.quality ?? 1
        r[i + 4] = m.basic ?? m.orders
        r[i + 5] = jobFields.payroll(b.businesses![name]) ?? 0
        r[i + 6] = staff
        r[i + 7] = output
        r[i + 8] = c?.budget ?? 0
        r[i + 9] = c?.sales ?? 0
        r[i + 10] = c?.supplied ?? 0
        r[i + 11] = c?.bought ?? 0
        r[i + 12] = c?.received ?? 0
        r.fill(0, i + 13, i + 23)
        i += 23
      }
    }
  })
  let i = start
  for (const b of active) {
    b.serviceSales = data[i + 8]
    if (b.insurance) b.insurance.payouts = data[i + 9]
    i += 10
    for (const name of names) {
      const m = b.serviceMarket![name],
        c = m.clients
      if (c?.budget && m.price > 0 && b.stock.energy > 0) {
        c.sales = data[i + 9]
        c.supplied = data[i + 10]
        c.bought = data[i + 11]
        c.received = data[i + 12]
      }
      m.capacity = data[i + 13]
      m.served = data[i + 14]
      m.waiting = data[i + 15]
      m.remoteIn = data[i + 16]
      m.remoteOut = data[i + 17]
      m.remoteIncome = data[i + 18]
      m.remoteExpense = data[i + 19]
      m.imports = data[i + 20]
      m.exports = data[i + 21]
      if (name === '教育・職業訓練') m.importedTraining = data[i + 22]
      i += 23
    }
  }
}
