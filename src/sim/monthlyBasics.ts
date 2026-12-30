import { basicItems } from './basicCatalog'
import { resources } from './core'
import { maintenanceUnits } from './facilities'
import {
  basis, branchWords, hasShipment, manifestWords, packShipment, packStock, sellProjected,
} from './factoryAccounts'
import { regionalBranches } from './firmBranches'
import { postInvoice } from './invoices'
import { material } from './materialId'
import type { prepareInvoices } from './monthlyInvoices'
import { diggingAt } from './ore'
import { plantLines } from './pitLines'
import { products } from './products'
import { recordSales, type blankSales } from './sales'
import type { Base, Business } from './types'

// Header and one account per facility, followed by the actual sellers.
// A working site has at most one seller per resource. Housing and other
// non-commercial facilities have operating expenses but no stock ledger.
const header = 17, width = 26
export function basicWords(areas: number, sites: number, facilities: number) {
  return areas * header + facilities * width + 5 * sites * (branchWords + manifestWords)
}

export function basicSize(b: Base, sites?: Base[]) {
  if (!b.facilities.length) return 0
  const register = sites && regionalBranches(b)
  let words = header + width * b.facilities.length
  for (let i = 0; i < 5; i++) {
    const facility = b.facilities[i]
    if (!facility?.level || basicItems(facility.type)[0] !== i) continue
    const group = register?.[facility.type]
    if (sites && !group) continue
    const n = group?.length ?? 1
    words += n * branchWords
    for (let j = 0; j < n; j++)
      if (hasShipment(group?.[j].site ?? b, i)) words += manifestWords
  }
  return words
}

type Sales = ReturnType<typeof blankSales>
export type BasicAccounts = {
  quote(b: Base, units: number): number | undefined
  sell(b: Base, slot: number, name: string, x: Business, reuse?: Sales): Sales | undefined
  post(b: Base, slot: number, x: Business, invoice: number, allocated: number, sale: Sales): boolean
}

const weights: number[] = []
export function prepareBasics(
  b: Base,
  sites: Base[] | undefined,
  invoices: ReturnType<typeof prepareInvoices> | undefined,
  positions: Map<Business, number>,
  data: Float64Array,
  wages: Map<Business, number>,
) {
  if (!data.length) return
  data[0] = 0
  if (!invoices || !b.plant) return
  const register = sites && regionalBranches(b)
  const p = b.plant
  const n = b.facilities.length
  // Single-site asset weights come from this closing's repair quote.
  // A district has a distinct roster and its own pooled equipment.
  data[1] = sites ? maintenanceUnits(b, weights) : 0
  data[2] = b.maintenancePaid ?? 1
  for (let i = 0; i < 5; i++) {
    data[6 + i] = b.maintenance?.[resources[i]] ?? 0
    data[11 + i] = p.unitCost?.[i] ?? p.price[i]
  }
  let cursor = header + width * n
  for (let slot = 0, at = header; slot < n; slot++, at += width) {
    data[at + 3] = 0
    const facility = b.facilities[slot]
    if (!facility?.level || slot === 5) continue
    const name = facility.type, x = b.businesses?.[name]
    const item = basicItems(name)[0] ?? -1
    if (!x || x.state === '閉鎖' || (item >= 0 && item !== slot)) continue
    const group = register?.[name]
    if (sites && !group) continue
    const count = item < 0 ? 0 : (group?.length ?? 1)
    let end = cursor + count * branchWords
    if (end > data.length) return
    data[at] = item
    data[at + 1] = cursor
    data[at + 2] = count
    data[at + 4] = slot
    data[at + 5] = positions.get(x) ?? -1
    data[at + 6] = invoices.namedBill(name)
    data[at + 7] = x.payroll ?? 0
    data[at + 8] = +!!x.newHire
    data[at + 9] = sites ? weights[slot] : 0
    data[at + 10] = item < 0 ? 0 : products[item].price
    // Reuse the row of the actual borrower. The national order of
    // applications already includes these jobs alongside factories.
    data[at + 14] = wages.get(x) ?? -1
    let ready = true
    for (let j = 0; j < count; j++, cursor += branchWords) {
      const site = group?.[j].site ?? b, shop = group?.[j].shop ?? x
      const local = site.plant!
      if ((site.plots?.[name]?.lots.length ?? 0) > 1) ready = false
      data[cursor] = sites ? (sites.length === count ? j : sites.indexOf(site)) : -1
      data[cursor + 1] = shop.payroll ?? 0
      data[cursor + 2] = shop.payroll ? basis(site, name) : 0
      data[cursor + 3] = shop.rate
      data[cursor + 4] = plantLines(site, shop)
      data[cursor + 5] = 0
      data[cursor + 8] = diggingAt(site, item)
      packStock(data, cursor, site, shop, item)
      data[cursor + 16] = local.unpaid?.[item] ?? 0
      data[cursor + 17] = local.made[item]
      data[cursor + 20] = local.spoiled?.[item] ?? 0
      data[cursor + 21] = local.productionCost?.[item] ?? local.price[item]
      data[cursor + 22] = local.salePrice?.[item] || local.price[item]
      if (hasShipment(site, item)) {
        if (end + manifestWords > data.length) return
        data[cursor + 5] = end
        packShipment(data, end, j, site, item)
        end += manifestWords
      }
    }
    cursor = end
    if (ready) data[at + 3] = 1
  }
  data[0] = n
  invoices.basics = {
    quote(market, units) {
      if (market !== b || units !== data[1] || data[2] !== (b.maintenancePaid ?? 1) ||
          data[3] !== (b.repairs?.used ?? 0) || data[4] !== p.price[material]) return
      for (let i = 0; i < 5; i++)
        if (data[6 + i] !== (b.maintenance?.[resources[i]] ?? 0) ||
            data[11 + i] !== (p.unitCost?.[i] ?? p.price[i])) return
      return data[16]
    },
    sell(market, slot, name, shop, reuse) {
      const at = header + width * slot
      const group = register?.[name]
      if (market !== b || slot >= n || data[at + 3] < 2 ||
          data[at] !== slot || basicItems(name)[0] !== slot ||
          (group?.length ?? 1) !== data[at + 2]) return
      return sellProjected(data, at, b, sites, name, slot, group, shop, reuse)
    },
    post(market, slot, shop, invoice, allocated, sale) {
      const at = header + width * slot
      if (market !== b || slot >= n || data[at + 3] !== 3 ||
          data[at + 7] !== (shop.payroll ?? 0) || data[at + 8] !== +!!shop.newHire ||
          data[at + 12] !== allocated || data[at + 13] !== invoice ||
          (slot === 3 && data[5] !== (p.nutrientBill ?? 0)) ||
          data[at + 19] !== sale.cost || data[at + 21] !== sale.revenue ||
          data[at + 24] !== sale.stockChange) return false
      recordSales(shop, sale)
      postInvoice(b, 0, data[at + 15])
      shop.cost = data[at + 16]
      shop.profit = data[at + 17]
      if (shop.newHire) {
        shop.reserves = data[at + 11]
        shop.newHire = undefined
      }
      shop.capacity = data[at + 18]
      shop.subsidy = 0
      return true
    },
  }
}
