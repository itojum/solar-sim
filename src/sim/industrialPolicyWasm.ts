import * as jobFields from './workplaceColumns'
import type { liveWorld } from '../wasm/live'
import type { Base, Faction, FactoryProject } from './types'
import { factoryFor, factoryItems, firstFactory } from './factories'
import { material } from './materialId'
import {
  normal,
  products,
  processRecipe,
  siteRestriction,
  productionRestriction,
} from './products'
import { firmBranches } from './firmBranches'
import { plantLines } from './pitLines'
import { installed } from './industry'
import { siteUnits, standing, takeMaterial } from './building'
import { updateProductionCost } from './costing'
import { fullOverhead } from './processing'
import { extension } from './basicCatalog'
import { install } from './capital'
import { invest } from './investment'

type Live = ReturnType<typeof liveWorld>

// A quote updates the plant's cost history. Preserve the lazy evaluation
// order, including failed opportunities with an export prospect.
export function candidate(
  rows: number[],
  b: Base,
  f: Faction,
  day: number,
  i: number,
  recipe: readonly (readonly [number, number])[],
  inputs: number,
) {
  const p = b.plant!,
    shop = b.businesses?.[factoryFor(i)!],
    closed = shop?.closedDay,
    offer = p.prospects?.[i]
  if (
    !offer &&
    closed !== undefined &&
    (day - closed < 360 ||
      !(p.stock[i] < Math.max(1e-6, p.target[i])) ||
      inputs < 1 ||
      !p.target[i])
  )
    return
  const blocked =
    inputs < 1 &&
    recipe.some(
      ([j]) =>
        j >= 5 &&
        !p.stock[j] &&
        !p.made[j] &&
        (j >= firstFactory || productionRestriction(b, f, j)),
    )
  if (blocked && !offer) return
  const cost = updateProductionCost(b, f, i)
  rows.push(
    i,
    inputs,
    p.stock[i],
    p.target[i],
    p.used[i],
    p.price[i],
    cost,
    offer?.price ?? 0,
    offer?.volume ?? 0,
    fullOverhead(installed(b), i),
    installed(b) * normal[i],
    closed === undefined ? NaN : day - closed,
    p.freight?.[i] ?? 0,
    products[i].price,
    standing(shop, day),
    shop?.recentOutput ?? 0,
    p.forecast?.[i] ?? 0,
    p.useTrend?.[i] ?? 0,
    b.supplyOrders?.[i] ?? 0,
    p.inquiries?.[i] ?? 0,
    Number(blocked),
  )
}

export function writeProjectOrders(
  rows: Float64Array,
  b: Base,
  f: Faction,
  projects: FactoryProject[],
) {
  const p = b.plant!,
    scale = installed(b)
  rows[0] = p.price[material]
  let at = 1
  for (const x of projects) {
    const i = factoryItems(x.name)[0],
      offer = p.prospects?.[i]
    rows.set(
      [
        scale * normal[i],
        x.standing ?? 0,
        b.businesses?.[factoryFor(i)!]?.recentOutput ?? 0,
        p.forecast?.[i] ?? 0,
        p.price[i],
        updateProductionCost(b, f, i),
        offer?.price ?? NaN,
        offer?.volume ?? 0,
        fullOverhead(scale, i),
        siteUnits(x),
        x.progress,
        x.months,
      ],
      at,
    )
    at += 15
  }
}

export function projectOrder(
  live: Live,
  b: Base,
  f: Faction,
  projects: FactoryProject[],
) {
  const data = live.ledger(147, 1 + projects.length * 15, (rows) => {
    writeProjectOrders(rows, b, f, projects)
  })
  return {
    bankable: !!data[14],
    queue: projects.map((_, j) => projects[data[15 + j * 15]]),
  }
}

export function investDistrict(live: Live, sites: Base[]) {
  // An expansion uses the site's own stock and retained earnings. Credit
  // and buyouts have already settled, so the decisions are independent.
  const active = sites.filter(
    (b) => b.factories?.length && !b.blockade && b.damage <= 0.25,
  )
  const conversions: { b: Base; idle: string }[] = []
  if (!active.length) return conversions
  let size = 0
  for (const b of active) size += 8 + 18 * b.factories!.length
  const data = live.ledger(148, size, (rows) => {
    let at = 0
    for (const b of active) {
      const p = b.plant!,
        names = b.factories!
      rows.set(
        [
          installed(b),
          p.stock[material],
          p.price[material],
          Number(
            b.damage <= 0.1 &&
              (b.maintenancePaid ?? 1) >= 1 &&
              b.status !== 'declining' &&
              b.status !== 'evacuating',
          ),
        ],
        at,
      )
      rows[at + 7] = names.length
      at += 8
      for (const name of names) {
        const x = b.businesses![name],
          i = factoryItems(name)[0]
        rows.set(
          [
            Number(jobFields.state(x) === '休止'),
            x.losses,
            x.arrears ?? 0,
            x.reserves,
            Number(
              i >= 5 &&
                x.profit > 0 &&
                !x.arrears &&
                !x.wageClaim &&
                !x.subsidy &&
                jobFields.state(x) !== '閉鎖' &&
                x.rate >= 1 &&
                !!x.capacity,
            ),
            x.capacity ?? 0,
            jobFields.payroll(x) ?? 0,
            x.customerFunds ?? 0,
            x.merchantDue ?? 0,
            x.advanced ?? 0,
            x.float ?? 0,
            x.expansion ?? 0,
            p.target[i],
            p.stock[i],
            p.made[i],
            p.price[i],
            p.inquiries?.[i] ? (p.netback?.[i] ?? 0) : 0,
            p.productionCost?.[i] ?? Infinity,
          ],
          at,
        )
        at += 18
      }
    }
  })
  let at = 0
  for (const b of active) {
    const names = b.factories!
    if (data[at + 5] !== -1) {
      const target = b.businesses![names[data[at + 5]]],
        amount = data[at + 6],
        units = data[at + 7]
      invest(target, amount)
      takeMaterial(b, units)
      install(b, target, amount, extension)
      target.reason = '受注に応じ内部留保で増設'
    }
    const idle = names[data[at + 4]]
    if (idle) conversions.push({ b, idle })
    at += 8 + 18 * names.length
  }
  return conversions
}

// One product per factory. Prepare demand before posting cash in reverse
// factory order. The sales and credit ledgers reuse scratch, so retain
// only the outputs needed by settlement.
export function factoryReview(
  live: Live,
  b: Base,
  f: Faction,
  names: string[],
) {
  if (!names.length) return
  const p = b.plant!
  let size = 2
  const offsets: number[] = []
  const recipes = names.map((name) => {
    const i = factoryItems(name)[0],
      branches = firmBranches(b, name)
    const allowed = branches
      ? branches.some(({ site }) => !siteRestriction(site, f, i))
      : !siteRestriction(b, f, i)
    const recipe = allowed ? processRecipe(b, i) : undefined
    offsets.push(size)
    size += 19 + 3 * (recipe?.length ?? 0)
    return recipe
  })
  const data = live.ledger(149, size, (rows) => {
    rows[0] = b.stock.energy
    rows[1] = b.damage
    for (let k = 0; k < names.length; k++) {
      const name = names[k],
        i = factoryItems(name)[0],
        branches = firmBranches(b, name),
        shop = b.businesses?.[name],
        recipe = recipes[k]
      const scale = branches
        ? branches.reduce((n, branch) => n + installed(branch.site), 0)
        : installed(b)
      let at = offsets[k]
      rows[at++] = scale
      rows[at++] = normal[i]
      rows[at++] = products[i].price
      rows[at++] = plantLines(b, shop)
      rows[at++] = shop?.rate ?? 1
      rows[at++] = Number(!!recipe)
      rows[at++] = p.target[i]
      rows[at++] = p.stock[i]
      rows[at++] = p.price[i]
      rows[at++] = p.available?.[i] ?? 0
      rows[at++] = p.made[i]
      rows[at++] = Number(!!b.recovery && i >= 34 && i <= 36)
      rows[at++] = recipe?.length ?? 0
      at += 6
      if (recipe)
        for (const [j, n] of recipe) {
          rows[at++] = n
          rows[at++] = p.price[j]
          rows[at++] = p.stock[j]
        }
    }
  })
  return offsets.map((i) => ({
    allowed: !!data[i + 5],
    critical: !!data[i + 11],
    fixed: data[i + 13],
    materials: data[i + 14],
    batch: data[i + 15],
    wanted: !!data[i + 16],
    opportunity: !!data[i + 17],
    overhead: data[i + 18],
  }))
}
