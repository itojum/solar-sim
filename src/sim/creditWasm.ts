import * as jobFields from './workplaceColumns'
import { unencumbered } from './branchCash'
import { marketAccess } from './tradeAccess'
import { relationKey } from './core'
import { workplaces } from './workplaces'
import type { liveWorld } from '../wasm/live'
import type { Bank, Holder, Savers, Proposal } from './credit'
import type { Base, Business, Faction, World } from './types'
type Live = ReturnType<typeof liveWorld>
type Loan = Bank['book'][number]

function append(w: World, l: Loan, row: number[]) {
  const b = w.bases[l.base]
  if (l.operator) {
    const id = l.operator,
      p = b?.plots?.[id.activity],
      x = b?.businesses?.[id.activity]
    const lot = !id.closed && p?.lots.find((t) => t.owner === id.owner)
    if (!lot || !p || !x || !lot.operating) return
    const e =
      lot.employer ?? (!lot.owner && p.lots.length === 1 ? x : undefined)
    row.push(
      6,
      l.balance,
      l.rate,
      l.principal,
      4,
      l.overdue ?? 0,
      l.missed,
      e && !e.arrears && !e.wageClaim ? e.reserves - (jobFields.payroll(e) ?? 0) : 0,
      unencumbered(x, p),
      0,
    )
    return
  }
  if (l.branch) {
    const id = l.branch
    const a =
      !id.closed &&
      w.companies?.[id.owner]?.branches.find(
        (t) => t.base === l.base && t.name === id.activity,
      )?.finance
    if (a)
      row.push(
        5,
        l.balance,
        l.rate,
        l.principal,
        l.term!,
        l.overdue ?? 0,
        l.missed,
        a.held,
        0,
        0,
      )
    return
  }
  if (l.company) {
    const company = w.companies?.[l.company]
    if (company)
      row.push(
        3,
        l.balance,
        l.rate,
        l.principal,
        l.term ?? 12,
        l.overdue ?? 0,
        l.missed,
        company.cash,
        Number(!!company.closed),
        0,
      )
  } else if (l.merchant !== undefined) {
    row.push(
      4,
      l.balance,
      l.merchant,
      l.missed,
      w.day,
      Number(!b || b.status === 'abandoned'),
      l.imports?.length ?? 0,
      0,
    )
    if (l.imports) for (const draw of l.imports) row.push(draw.due, draw.amount)
  } else if (l.home) {
    if (!b?.households || b.status === 'abandoned') return
    const groups = b.households.groups
    row.push(2, l.balance, l.rate, l.principal, l.missed, groups.length)
    for (const g of groups) row.push(g.savings, g.spent, g.capitalIncome ?? 0)
  } else if (l.cargo) {
    const x = b?.businesses?.[l.name]
    if (x) row.push(7, l.balance, l.rate, x.reserves)
  } else {
    const x = b?.businesses?.[l.name]
    if (
      !x ||
      jobFields.state(x) === '閉鎖' ||
      b.status === 'abandoned' ||
      b.factoryProjects?.some((p) => p.name === l.name)
    )
      return
    row.push(
      1,
      x.reserves,
      l.balance,
      l.rate,
      l.principal,
      l.term ?? (l.bridge ? 4 : 16),
      l.missed,
      l.overdue ?? -1,
      +!!l.graceUsed,
      +!!l.refinanced,
      jobFields.payroll(x) ?? 0,
      jobFields.disbursed(x) ?? 0,
      x.customerFunds ?? 0,
      x.merchantDue ?? 0,
      +!!x.arrears,
      x.capacity ?? 0,
      x.profit,
      x.earningsTrend ?? x.profit,
      +!!x.badDebt,
      0,
    )
  }
}

export function prepareRepayments(live: Live, w: World, active: Faction[]) {
  const input: number[] = []
  const offsets = new Map<Loan, number>()
  for (const f of active)
    for (const loan of f.bank!.book) {
      const start = input.length
      append(w, loan, input)
      if (input.length !== start) offsets.set(loan, start)
    }
  // Later collections may call other Wasm ledgers before reaching this row.
  const paid = input.length
    ? live.ledger(132, input.length, (data) => data.set(input)).slice()
    : new Float64Array()
  function result(l: Loan, valid: (at: number) => boolean) {
    const k = offsets.get(l)
    if (k !== undefined && valid(k + 1)) return paid.subarray(k + 1)
    const row: number[] = []
    append(w, l, row)
    return live.ledger(132, row.length, (data) => data.set(row)).subarray(1)
  }
  return {
    facility(l: Loan, held: number, limit = 0) {
      return result(l, (k) => held === input[k + 6] && limit === input[k + 7])
    },
    cargo(l: Loan, x: Business, bank: Bank) {
      const r = result(l, (k) => x.reserves === input[k + 2])
      bank.cash += r[0]
      x.reserves = r[2]
      return !!r[1]
    },
    firm(x: Business, l: Loan, bank: Bank) {
      const r = result(l, (k) => x.reserves === input[k])
      x.reserves = r[0]
      l.balance = r[1]
      l.missed = r[4]
      l.overdue = r[5]
      if (r[6]) l.graceUsed = true
      if (r[7] && !l.refinanced) {
        l.principal = r[2]
        l.term = r[3]
        l.refinanced = true
      }
      bank.cash += r[8]
      return r[9]
    },
    mortgage(l: Loan, bank: Bank) {
      const b = w.bases[l.base]
      if (!b?.households || b.status === 'abandoned') return false
      const groups = b.households.groups
      const r = result(l, (k) =>
        groups.every(
          (g, j) =>
            g.savings === input[k + 5 + 3 * j] &&
            (g.capitalIncome ?? 0) === input[k + 7 + 3 * j],
        ),
      )
      if (r[1] > 0)
        for (const [j, g] of groups.entries()) {
          g.savings = r[5 + j * 3]
          g.capitalIncome = r[7 + j * 3]
        }
      bank.cash += r[1]
      l.balance = r[0]
      l.missed = r[3]
      return l.missed < 4
    },
    company(l: Loan, bank: Bank) {
      const c = w.companies?.[l.company!]
      if (!c) {
        bank.writeOff += l.balance
        l.balance = 0
        return
      }
      const r = result(l, (k) => c.cash === input[k + 6])
      c.cash = r[6]
      c.interest = (c.interest ?? 0) + r[2]
      bank.cash += r[1]
      l.balance = c.debt = r[0]
      l.overdue = c.overdue = r[4]
      l.missed = r[5]
      if (r[8] > 0) {
        bank.writeOff += r[8]
        c.defaulted = r[8]
      }
    },
    merchant(l: Loan, bank: Bank) {
      const b = w.bases[l.base]
      const r = result(l, () => true)
      let keep = 0
      if (l.imports) {
        for (const [i, d] of l.imports.entries()) {
          const status = r[7 + 2 * i]
          if (status < 0) {
            if (b) b.merchantCredit = undefined
            bank.writeOff += d.amount
          } else {
            if (status === 1) d.late = true
            l.imports[keep++] = d
          }
        }
        l.imports.length = keep
      }
      if (r[6] > 0) {
        if (b) b.merchantCredit = undefined
        bank.writeOff += r[6]
      }
      l.balance = r[0]
      l.missed = r[2]
    },
  }
}

export function clearBanks(
  live: Live,
  active: Faction[],
  transition: (f: Faction, crisis: boolean) => void,
) {
  if (!active.length) return
  const data = live.ledger(133, active.length * 12, (row) => {
    for (const [i, f] of active.entries()) {
      const b = f.bank!,
        p = f.budget?.finance
      row.set(
        [
          b.cash,
          b.loans,
          b.deposits,
          b.funding ?? 0,
          b.equity,
          b.writeOff,
          b.stress,
          +!!b.crisis,
          +!!p,
          p?.baseRate ?? 0,
          p?.rate ?? 0.02,
          0,
        ],
        12 * i,
      )
    }
  })
  for (const [i, f] of active.entries()) {
    const b = f.bank!,
      p = f.budget?.finance,
      k = i * 12
    b.cash = data[k]
    b.deposits = data[k + 2]
    b.funding = data[k + 3]
    b.equity = data[k + 4]
    b.stress = data[k + 6]
    transition(f, !!data[k + 7])
    b.rate = data[k + 10]
    if (p) p.cash += data[k + 11]
  }
}

export function subscribeFunds(
  live: Live,
  active: Faction[],
  savers: Record<string, Savers>,
  holders: Record<string, Holder[]>,
) {
  const indices = new Map<Holder, number>()
  const people: number[] = [0],
    books: number[] = []
  function id(g: Holder) {
    const prior = indices.get(g)
    if (prior !== undefined) return prior
    const next = indices.size
    indices.set(g, next)
    people.push(
      g.savings,
      g.capitalIncome ?? 0,
      'spent' in g ? Number(g.spent) : 0,
      'reserveTarget' in g ? Number(g.reserveTarget ?? 0) : 0,
      0,
      0,
    )
    return next
  }
  for (const f of active) {
    const b = f.bank!,
      existing = holders[f.id] ?? [],
      entries = savers[f.id].entries
    books.push(
      b.cash,
      b.deposits,
      b.equity,
      b.loans,
      Number(b.crisis),
      existing.length + entries.length,
    )
    for (const g of existing) books.push(id(g), g.fundUnits![f.id], 0, 0)
    for (const { g } of entries) books.push(id(g), 0, 1, 0)
  }
  if (!indices.size) return
  people[0] = indices.size
  const data = live.ledger(134, people.length + books.length, (row) => {
    row.set(people)
    row.set(books, people.length)
  })
  for (const [g, i] of indices) {
    g.savings = data[1 + 6 * i]
    if (data[6 + 6 * i]) g.capitalIncome = data[2 + 6 * i]
  }
  let k = people.length
  for (const f of active) {
    const b = f.bank!
    b.cash = data[k]
    b.deposits = data[k + 1]
    b.equity = data[k + 2]
    k += 6
    for (const g of holders[f.id] ?? []) {
      if (data[k + 3]) g.fundUnits![f.id] = data[k + 1]
      k += 4
    }
    for (const { g } of savers[f.id].entries) {
      if (data[k + 3]) {
        const units = (g.fundUnits ??= {})
        units[f.id] = (units[f.id] ?? 0) + data[k + 1]
      }
      k += 4
    }
  }
}

export function rankSites<T extends { b: Base }>(
  live: Live,
  sites: T[],
  savers: Record<string, Savers>,
) {
  const input = [sites.length]
  for (const [id, { b }] of sites.entries())
    input.push(id, b.accounts?.exports ?? 0, b.unrest, b.damage)
  for (const { b } of sites) {
    const k = input.length
    input.push(0)
    for (const { shop: x } of workplaces(b.businesses)) {
      if (jobFields.state(x) === '閉鎖') continue
      input[k]++
      input.push(x.earningsTrend ?? x.profit, x.turnoverTrend ?? x.revenue ?? 0)
    }
  }
  let offset = input.length
  const funds = Object.values(savers).flatMap((pool) => pool.funds)
  for (const fund of funds) {
    input.push(fund.members.length)
    for (const { g } of fund.members)
      input.push(g.savings, g.spent, g.reserveTarget ?? 0)
  }
  const data = live.ledger(135, input.length, (d) => d.set(input))
  for (const fund of funds) {
    fund.free = data[offset++]
    for (const entry of fund.members) {
      entry.free = data[offset]
      offset += 3
    }
  }
  const order = sites.slice()
  for (let i = 0; i < sites.length; i++) sites[i] = order[data[1 + 4 * i]]
}

export function rankBids(
  live: Live,
  w: World,
  projects: Proposal[],
  savers: Record<string, Savers>,
) {
  if (!projects.length) return []
  const bodies = new Map<string, number>()
  function body(id: string) {
    if (!bodies.has(id)) bodies.set(id, bodies.size)
    return bodies.get(id)!
  }
  const funds: Savers['funds'] = []
  const input = [0, 0]
  const groups = []
  for (const id in savers) {
    const home = w.factions[id]
    if (home.bank!.crisis) continue
    const start = funds.length
    for (const sponsor of savers[id].funds) {
      if (sponsor.free <= 0) continue
      funds.push(sponsor)
      input.push(sponsor.free, body(w.bases[sponsor.site].bodyId))
    }
    if (start !== funds.length)
      groups.push({ id, start, end: funds.length, trade: home.values.trade })
  }
  let capacity = 0
  for (const [i, { f, b, yieldRate, amount }] of projects.entries()) {
    if (yieldRate <= b.damage) continue
    for (const { id, start, end, trade } of groups) {
      let trust = -1
      if (id !== f.id) {
        trust = w.relations[relationKey(id, f.id)] ?? 0
        if (
          trust < 20 ||
          marketAccess(w, id, f.id) === '全面禁輸' ||
          w.wars.some(
            (r) =>
              (r.attacker === id && r.defender === f.id) ||
              (r.defender === id && r.attacker === f.id),
          )
        )
          continue
      }
      input.push(
        i,
        amount,
        yieldRate,
        b.damage,
        trust,
        trade,
        start,
        end,
        body(b.bodyId),
      )
      capacity += end - start
    }
  }
  if (!capacity) return []
  input[0] = funds.length
  input[1] = input.length
  const data = live.ledger(136, input.length + 4 * capacity, (d) =>
    d.set(input),
  )
  const result = []
  for (let j = 0; j < data[0]; j++) {
    const k = input.length + 4 * j
    result.push({ project: projects[data[k]], sponsor: funds[data[k + 1]] })
  }
  return result
}
