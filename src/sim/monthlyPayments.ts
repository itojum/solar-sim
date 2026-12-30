import type { engine } from '../wasm/engine'
import type { Operating } from './monthlyBatch'
import type { Base, World } from './types'
import { prepareBasics } from './monthlyBasics'
import { subsidyMonth, yardWords } from './subsidyMonth'
import { prepareCargo, cargoWords } from './monthlyCargo'
import { inventoryPayroll } from './inventoryPayroll'

type Area = { b: Base; district?: { sites: Base[] }; tasks?: { operating?: Operating } }
type Monthly = NonNullable<typeof engine>['production']

// Each country can have its own bank and initial GDP table. Applications
// and payroll rows use the same opening roster but have different orders.
export function paymentWords(areas: number, shops: number, factories: number) {
  return 7 + areas * (29 + 14 + 120 + 1 + 12 + 5 + yardWords) +
    shops * (21 + 19) + factories * 2 + cargoWords(areas, shops)
}

// Contiguous trailer after the regional inputs. Send offsets, not JS
// references. The matching of firms to their national claims takes place
// once, while the regional businesses still have their opening identities.
export function preparePayments(w: World, batches: Area[], monthly: Monthly, scratchStart: number) {
  if (!batches.length) return
  const markets = batches.map(area => area.b)
  // Use one contiguous view per ledger. No intermediate JS arrays, and
  // the next region starts after the last actual claim, not its upper bound.
  const header = monthly.allocate(3)
  const grants = subsidyMonth(w, markets, true, monthly.remaining())
  const aid = monthly.allocate(grants.rows.length)
  const wages = inventoryPayroll(w, markets, true, monthly.remaining())
  const loans = monthly.allocate(wages.rows.length)
  const cargo = prepareCargo(w, markets, batches.map(area => area.tasks?.operating?.review),
    scratchStart, monthly.remaining())
  const advances = monthly.allocate(cargo.rows.length)
  header[0] = aid.length
  header[1] = loans.length
  header[2] = advances.length
  let links = 0
  for (const area of batches) {
    const review = area.tasks?.operating?.review
    links += 5 + yardWords + (review ? 2 * review.data[0] : 0)
  }
  const row = monthly.allocate(links)
  monthly.area(0).clearing!.sections[19] = 3 + aid.length + loans.length + advances.length + links
  let k = 0
  for (const area of batches) {
    const review = area.tasks?.operating?.review
    const tasks = area.tasks?.operating
    if (tasks) prepareBasics(area.b, area.district?.sites, tasks.invoices, grants.positions, tasks.basics, wages.positions)
    row[k] = review?.accounts.start ?? 0
    grants.yard(area.b, area.district?.sites, area.tasks?.operating?.invoices?.yard ?? -1, row, k + 5)
    k += 5 + yardWords
    if (!review) continue
    const { factories, businesses } = area.b
    for (let j = 0; j < review.data[0]; j++) {
      const shop = businesses?.[factories![j]]
      row[k++] = shop ? grants.positions.get(shop) ?? -1 : -1
      row[k++] = shop ? wages.positions.get(shop) ?? -1 : -1
    }
  }
  return {
    cargo: () => cargo.forecast(advances),
    subsidies: () => grants.forecast(aid),
    payroll: () => wages.forecast(loans),
  }
}
