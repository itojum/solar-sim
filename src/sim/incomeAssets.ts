import { engine } from '../wasm/engine'
import { incomeLedger } from './incomeWasm'
import { baseIndex } from './baseIndex'
import { workplaces } from './workplaces'
import { START_DAY } from './core'
import { consumerIndex } from './cpi'
import { poorShare } from './households'
import type { Household, Households } from './households'
import type { Base, World } from './types'

export const incomeBands = [
  '貧困層',
  '低所得層',
  '中間所得層',
  '高所得層',
  '富裕層',
] as const

// The first threshold is also the poverty line used by the household model.
// The others are scenario assumptions measured in the same monthly baskets.
const boundaries = [1, 2, 4, 8]
export type IncomeBand = {
  population: number
  disposable: number
  savings: number
  bonds: number
  shares: number
  stakes: number
  property: number
  debt: number
}

export type IncomeRecord = {
  // Person-periods and real income accumulated since the last review.
  residents: number
  purchasing: number
  // Four cumulative cutoffs for people, then four for their income.
  cutoffs: number[]
  population: number
  savings: number
  disposable: number
  shares: number
  stakes: number
}

function classify(row: IncomeRecord, mean: number) {
  for (let j = 0; j < boundaries.length; j++) {
    row.cutoffs[j] = poorShare(mean, boundaries[j])
    row.cutoffs[4 + j] = poorShare(mean, boundaries[j], true)
  }
  row.residents = row.purchasing = 0
}

export function recordOf(g: Household) {
  return (g.incomeRecord ??= {
    residents: 0,
    purchasing: 0,
    cutoffs: [],
    population: NaN,
    savings: NaN,
    disposable: NaN,
    shares: NaN,
    stakes: NaN,
  })
}

// Read each existing claim once. A reporting row grants neither extra cash
// nor an additional claim on the issuer. Investment principal is not income.
export function closeIncomeAccounts(w: World) {
  if (engine?.world) return incomeLedger(w, engine.world)
  const quarter = (w.day - START_DAY) % 90 === 0
  for (const b of baseIndex(w).all) {
    const h = b.households
    if (!h || b.unmanned || b.status === 'abandoned') continue
    const floor = 0.03 * (consumerIndex(b) / 100)
    const inKind = b.occupations?.inKind ?? 0
    h.mortgage = 0
    for (let i = 0; i < h.groups.length; i++) {
      const g = h.groups[i]
      const row = recordOf(g)
      // Opening resources are from a rehearsal with a separate treasury.
      if (w.day === START_DAY) g.bonds = g.capitalIncome = 0
      row.population = g.population
      row.savings = g.savings
      row.disposable =
        g.wages +
        g.support +
        g.benefits +
        g.dividends +
        (g.companyTransfer ?? 0) +
        (g.capitalIncome ?? 0) +
        (i === 0 ? inKind : 0)
      if (g.companyTransfer) g.companyTransfer = 0
      row.stakes = row.shares = 0
      for (const bank in g.fundUnits) row.shares += g.fundUnits[bank]
      row.residents += g.population
      row.purchasing += floor > 0 ? row.disposable / floor : 0
      if (quarter || !row.cutoffs.length)
        classify(row, row.residents > 0 ? row.purchasing / row.residents : 0)
    }
  }

  readClaims(
    w,
    (row, amount) => {
      row.stakes += amount
    },
    (h, amount) => {
      h.mortgage = (h.mortgage ?? 0) + amount
    },
  )
}

export function readClaims(
  w: World,
  stake: (row: IncomeRecord, amount: number) => void,
  mortgage: (h: Households, amount: number) => void,
) {
  // Read after resetting all recipients, including those at later sites.
  for (const b of baseIndex(w).all) {
    if (b.status === 'abandoned') continue
    for (const { shop: x } of workplaces(b.businesses)) {
      if (!x.recoveryShares || x.state === '閉鎖') continue
      for (const { site, owner, amount } of x.recoveryShares) {
        if (typeof owner !== 'number') continue
        const row = w.bases[site]?.households?.groups[owner]?.incomeRecord
        if (row) stake(row, amount)
      }
    }
  }
  for (const id in w.factions) {
    const loans = w.factions[id].bank?.book
    if (!loans) continue
    for (const l of loans) {
      if (l.home) {
        const h = w.bases[l.base]?.households
        if (h) mortgage(h, l.balance)
      } else if (l.foreign && l.stake > 0) {
        let owner = w.factions[l.foreign]
        while (owner?.mergedInto) owner = w.factions[owner.mergedInto]
        if (!owner) continue
        // Match the exact destination used by credit.payParticipants.
        const add = (site: string | undefined, amount: number) => {
          const b = site ? w.bases[site] : undefined
          const recipient =
            b?.ownerId === owner.id && b.households
              ? b
              : w.bases[owner.capitalId]
          if (recipient?.ownerId !== owner.id) return
          const row = recipient.households?.groups[l.group ?? 1]?.incomeRecord
          if (row) stake(row, amount)
        }
        if (l.participants) {
          for (const site in l.participants) add(site, l.participants[site])
        } else add(l.site, l.stake)
      }
    }
  }
}

const blank = (): IncomeBand => ({
  population: 0,
  disposable: 0,
  savings: 0,
  bonds: 0,
  shares: 0,
  stakes: 0,
  property: 0,
  debt: 0,
})

function distribute(
  bands: IncomeBand[],
  g: Household,
  housing: number,
  debt: number,
) {
  const row = g.incomeRecord!
  let people = 0,
    money = 0
  for (let j = 0; j < bands.length; j++) {
    const b = bands[j]
    const upper = j === 4 ? 1 : row.cutoffs[j]
    const income = j === 4 ? 1 : row.cutoffs[j + 4]
    const weight = income - money
    b.population += row.population * (upper - people)
    b.disposable += row.disposable * weight
    b.savings += row.savings * weight
    b.bonds += (g.bonds ?? 0) * weight
    b.shares += row.shares * weight
    b.stakes += row.stakes * weight
    b.property += housing * weight
    b.debt += debt * weight
    people = upper
    money = income
  }
}

// Build the five rows only when requested. No population × age × job ×
// income cross product and no additional historical copies of portfolios.
export function incomeSummary(bases: Base[]): IncomeBand[] | undefined {
  const bands = incomeBands.map(blank)
  let seen = false
  for (const b of bases) {
    const h = b.households
    if (!h || b.unmanned || b.status === 'abandoned') continue
    let total = 0
    for (const g of h.groups) {
      if (!g.incomeRecord) return
      total += g.incomeRecord.population
    }
    if (total <= 0) continue
    seen = true
    for (const g of h.groups) {
      const share = g.incomeRecord!.population / total
      distribute(
        bands,
        g,
        (b.capital?.housing ?? 0) * share,
        (h.mortgage ?? 0) * share,
      )
    }
  }
  return seen ? bands : undefined
}
