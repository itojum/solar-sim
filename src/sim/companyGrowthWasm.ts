import type { liveWorld } from '../wasm/live'
import type { Base, Business, World } from './types'
import type { Workshop } from './plots'
import type { Company } from './companies'
import { note } from './companies'
import {
  companyKeys,
  companyValues,
  completeValues,
  valuesOf,
} from './companyValues'
import { marketAccess } from './tradeAccess'
import { products } from './products'
import { factoryItems } from './factories'
import { YEAR } from './core'
import { installed } from './industry'
import { extension } from './basicCatalog'
import { material } from './materialId'
import { newLot, plotsText } from './plotRecords'
import { blankLot, lotWidth, postLot, writeLot } from './companyRightsWasm'
import type { Service } from './services'

const bankWidth = 10,
  siteWidth = 14,
  plotWidth = 35,
  firmWidth = 91
type PlotRow = {
  b: Base
  p: Workshop
  x: Business
  name: string
  first: number
  count: number
}
function key<K>(table: Map<K, number>, value: K) {
  let n = table.get(value)
  if (n === undefined) table.set(value, (n = table.size))
  return n
}

// The annual decision shares balances across all companies. Do not build
// the Cartesian product of investors and plants or pre-approve a loan:
// the next buyer must see all prior purchases on the same day.
export function investCompanies(
  live: ReturnType<typeof liveWorld>,
  w: World,
  firms: Company[],
) {
  if (!firms.length) return
  const sites = new Map<Base, number>(),
    names = new Map<string, number>(),
    bodies = new Map<string, number>()
  const countries = new Map<string, number>(),
    owners = new Map<string, number>()
  const plots: PlotRow[] = []
  let slots = 0
  for (const f of firms) {
    key(owners, f.id)
    key(sites, w.bases[f.home])
    key(countries, f.country)
  }
  for (const b of Object.values(w.bases)) {
    if (!b.plant) continue
    for (const name in b.plots) {
      const p = b.plots[name],
        x = b.businesses?.[name]
      if (!x || p.last !== w.day || p.streak < 6 || p.pledged) continue
      key(sites, b)
      // The cooperative must keep at least one unit of the original ten.
      const coop = p.lots.find((l) => !l.owner)
      const count =
        p.lots.length +
        Math.min(firms.length, Math.max(0, Math.ceil((coop?.units ?? 0) - 1)))
      plots.push({ b, p, x, name, first: slots, count })
      slots += count
    }
  }
  for (const b of sites.keys()) key(countries, b.ownerId)
  const loans: number[] = []
  for (const [id, country] of countries) {
    const bank = w.factions[id]?.bank
    if (!bank) continue
    for (const l of bank.book) {
      const owner = l.company ?? l.branch?.owner ?? l.operator?.owner
      if (!owner) continue
      const firm = owners.get(owner)
      if (firm !== undefined) loans.push(country, firm, l.balance)
    }
  }
  const siteStart = 9 + countries.size * bankWidth,
    plotStart = siteStart + sites.size * siteWidth,
    firmStart = plotStart + plots.length * plotWidth,
    lotStart = firmStart + firms.length * firmWidth,
    matrix = lotStart + slots * lotWidth,
    recipe = matrix + countries.size ** 2,
    exposures = recipe + 1600,
    ledger = exposures + countries.size * firms.length
  const data = live.ledger(177, ledger + loans.length, (d) => {
    d.set([
      w.day,
      extension,
      90 / YEAR,
      countries.size,
      sites.size,
      plots.length,
      firms.length,
      slots,
      loans.length / 3,
    ])
    let k = 9
    for (const id of countries.keys()) {
      const c = w.factions[id],
        bank = c?.bank,
        account = c?.budget
      d.set(
        [
          Number(!!bank && !bank.crisis && !c.mergedInto),
          bank?.cash ?? 0,
          bank?.deposits ?? 0,
          bank?.equity ?? 0,
          bank?.loans ?? 0,
          bank?.rate ?? 0,
          bank?.funding ?? 0,
          account?.finance?.cash ?? 0,
          account?.finance ? account.trend : 0,
          0,
        ],
        k,
      )
      k += bankWidth
    }
    for (const b of sites.keys()) {
      const p = b.plant
      d.set(
        [
          countries.get(b.ownerId)!,
          key(bodies, b.bodyId),
          Number(
            !b.blockade &&
              b.status !== 'abandoned' &&
              b.status !== 'evacuating',
          ),
          Number(b.status !== 'declining'),
          b.damage,
          b.maintenancePaid ?? 1,
          installed(b),
          b.industry ?? (b.unmanned ? 100 : b.population / 1000),
          p?.stock[material] ?? 0,
          p?.price[material] ?? 0,
          b.enterpriseStock?.shipped[material] ?? 0,
          b.capital?.stock ?? 0,
          b.capital?.pending ?? 0,
          0,
        ],
        k,
      )
      k += siteWidth
    }
    for (const { b, p, x, name, first, count } of plots) {
      const plant = b.plant!,
        i = p.item,
        c = x.capital
      const market = b.serviceMarket?.[name as Service],
        office = name === 'オフィス' ? b.businessOffice : undefined
      d.set(
        [
          sites.get(b)!,
          key(names, name),
          i,
          p.streak,
          p.book,
          x.profit,
          x.revenue ?? 0,
          x.arrears ?? 0,
          x.subsidy ?? 0,
          x.losses,
          x.capacity ?? 0,
          x.expansion ?? 0,
          plant.stock[i] ?? 0,
          plant.target[i] ?? 0,
          plant.price[i] ?? 0,
          plant.inquiries?.[i] ? (plant.netback?.[i] ?? 0) : 0,
          plant.productionCost?.[i] ?? Infinity,
          plant.made[i] ?? 0,
          Number(!!(market || office)),
          market?.orders ?? office?.demand ?? 0,
          market?.served ?? office?.purchases ?? 0,
          market?.price ?? 1,
          x.wageClaim ?? 0,
          x.reserves,
          p.installed ?? 1,
          p.active,
          c?.structure ?? 0,
          c?.machines ?? 0,
          c?.digital ?? 0,
          c?.transport ?? 0,
          x.pit && !x.pit.pooled ? x.pit.units : NaN,
          x.pit?.value ?? 0,
          first,
          count,
          0,
        ],
        k,
      )
      k += plotWidth
      let at = lotStart + first * lotWidth
      for (const l of p.lots) {
        const owner = l.owner ? (owners.get(l.owner) ?? -2) : -1
        writeLot(d, at, l, owner)
        if (owner >= 0) {
          const r = firms[owner].branches.find(
            (t) => t.base === b.id && t.name === name,
          )
          d[at + 10] = Number(!!r && !r.losses && !r.finance && !r.defaulted)
          d[at + 11] = r?.remitted ?? 0
        }
        at += lotWidth
      }
      for (let i = p.lots.length; i < count; i++, at += lotWidth)
        blankLot(d, at)
    }
    for (const f of firms) {
      const m = f.management,
        flows = f.reports?.flows
      const review = flows?.length === 12
      const prefs = completeValues(w.seed, f.id, f.values)
      const next =
        review &&
        ((m?.losses ?? 0) >= 2 ||
          w.day - (m?.since ?? f.founded ?? w.day) >= 15 * 360)
          ? companyValues(w.seed, f.id + '/' + ((m?.generation ?? 1) + 1))
          : prefs
      d.set(
        [
          countries.get(f.country)!,
          sites.get(w.bases[f.home])!,
          key(names, f.specialty),
          factoryItems(f.specialty)[0] ?? -1,
          f.score ?? NaN,
          f.branches.length,
          Number(f.branches.some((r) => r.losses)),
          f.closed ?? 0,
          f.overdue ?? 0,
          f.defaulted ?? 0,
          Number(w.companies?.[f.id] === f),
          f.cash,
          f.capital,
          f.debt ?? 0,
          f.drawn ?? 0,
          f.invested,
          f.extensions ?? 0,
          f.minorities ?? 0,
          f.lastIncome ?? 0,
          f.stake ? (owners.get(f.stake.holder) ?? -2) : -1,
          Number(review),
          m?.generation ?? 1,
          m?.since ?? f.founded ?? w.day,
          m?.losses ?? 0,
          m?.sales ?? NaN,
        ],
        k,
      )
      for (let j = 0; j < companyKeys.length; j++) {
        const axis = companyKeys[j]
        d[k + 25 + j] = prefs[axis]
        d[k + 31 + j] = next[axis]
      }
      for (let j = 0; j < 12; j++) {
        const sample = f.samples?.[j]
        if (review) {
          d[k + 37 + 2 * j] = flows[j][0]
          d[k + 38 + 2 * j] = flows[j][2]
        }
        d[k + 61 + 2 * j] = sample?.[0] ?? 0
        d[k + 62 + 2 * j] = sample?.[1] ?? 0
      }
      d[k + 90] = f.purchases
      k += firmWidth
    }
    k = matrix
    for (const from of countries.keys())
      for (const to of countries.keys()) {
        const access = marketAccess(w, from, to)
        d[k++] = Number(access !== '全面禁輸' && access !== '経済制裁')
      }
    d.fill(0, recipe, exposures)
    for (let i = 0; i < products.length; i++)
      for (const [j] of products[i].recipe) d[recipe + 40 * i + j] = 1
    d.set(loans, ledger)
  })
  for (const [id, index] of countries) {
    const c = w.factions[id],
      bank = c?.bank
    if (!bank) continue
    const k = 9 + index * bankWidth
    bank.cash = data[k + 1]
    bank.loans = data[k + 4]
    if (data[k + 9]) {
      bank.funding = data[k + 6]
      c.budget!.finance!.cash = data[k + 7]
    }
  }
  for (const [b, index] of sites) {
    const k = siteStart + index * siteWidth
    if (!data[k + 13]) continue
    b.plant!.stock[material] = data[k + 8]
    if (b.enterpriseStock) b.enterpriseStock.shipped[material] = data[k + 10]
    const cap = (b.capital ??= {
      pending: 0,
      lastInvestment: 0,
      stock: 0,
      depreciation: 0,
      housing: 0,
      damage: b.damage,
    })
    cap.stock = data[k + 11]
    cap.pending = data[k + 12]
  }
  for (const [j, { p, x, first, count }] of plots.entries()) {
    const k = plotStart + j * plotWidth
    if (!data[k + 34]) continue
    x.reserves = data[k + 23]
    p.active = data[k + 25]
    if (data[k + 34] === 2) {
      if (x.pit) x.pit.pooled = true
      const c = (x.capital ??= {
        structure: 0,
        machines: 0,
        digital: 0,
        transport: 0,
      })
      c.structure = data[k + 26]
      c.machines = data[k + 27]
      c.digital = data[k + 28]
      c.transport = data[k + 29]
      x.expansion = data[k + 11]
      p.installed = data[k + 24]
    }
    for (let n = 0; n < count; n++) {
      const at = lotStart + (first + n) * lotWidth
      const id = data[at]
      if (id === -3) break
      if (n === p.lots.length) p.lots.push(newLot(firms[id].id, 0))
      const l = p.lots[n]
      postLot(l, data, at)
      if (data[at + 5] !== 0) {
        const gear = (l.equipment ??= { lines: 0, value: 0 })
        gear.lines = data[at + 5]
        gear.value = data[at + 6]
      }
    }
  }
  // Event order and contract identity must match the bid order, even though
  // final balances and physical ownership are already known.
  for (const [j, f] of firms.entries()) {
    const k = firmStart + j * firmWidth
    if (data[k + 20]) {
      const prefs = valuesOf(w.seed, f)
      for (const [n, axis] of companyKeys.entries())
        prefs[axis] = data[k + 25 + n]
      const m = (f.management ??= { generation: 1, since: w.day, losses: 0 })
      m.generation = data[k + 21]
      m.since = data[k + 22]
      m.losses = data[k + 23]
      m.sales = data[k + 24]
    }
    f.cash = data[k + 11]
    f.invested = data[k + 15]
    const action = data[k + 85],
      selected = data[k + 86],
      price = data[k + 87],
      loan = data[k + 88]
    if (!action) continue
    if (action === 3) {
      const target = firms[selected]
      target.stake = { holder: f.id, paid: price, dividends: 0 }
      f.minorities = data[k + 17]
      note(
        w,
        f,
        w.bases[target.home],
        (target.identity?.name ?? target.specialty + '社') + 'に少数出資',
      )
      continue
    }
    const { b, name } = plots[selected]
    if (loan) {
      const local = action === 2,
        bank = w.factions[local ? b.ownerId : f.country].bank!
      const contract = {
        name: local ? '支店 ' + f.id + ' ' + name : '本社 ' + f.id,
        base: local ? b.id : f.home,
        principal: loan,
        balance: loan,
        rate: bank.rate,
        missed: 0,
        stake: 0,
        age: 0,
      }
      if (local) {
        bank.book.push({
          ...contract,
          branch: { owner: f.id, activity: name },
          term: 16,
        })
        f.branches.find((t) => t.base === b.id && t.name === name)!.finance = {
          lender: b.ownerId,
          balance: loan,
          next: data[k + 89],
          held: 0,
          missed: 0,
        }
      } else {
        bank.book.push({ ...contract, company: f.id, term: 12 })
        f.debt = data[k + 13]
        f.drawn = data[k + 14]
      }
    }
    if (action === 4) {
      f.purchases = data[k + 90]
      f.branches.find((t) => t.base === b.id && t.name === name)!.cost += price
      // Purchases carry no loan, so the repayment column holds the plots.
      note(w, f, b, name + 'の' + plotsText(data[k + 89]) + 'を取得')
    } else if (action === 1) {
      f.purchases = data[k + 90]
      f.branches.push({ base: b.id, name, cost: price, losses: 0 })
      note(w, f, b, name + 'の1区画を取得')
    } else {
      f.extensions = data[k + 16]
      note(w, f, b, name + (loan ? 'の設備を現地融資で増設' : 'の設備を増設'))
    }
  }
}
