import { shipNumber } from './shipColumns'
import * as jobFields from './workplaceColumns'
import * as branchFacts from './branchFacts'
import { layOutInstitutions } from './shapes'
import { efficiencyGrade, matchingEfficiency } from '../data/efficiency'
import { localTech } from './localTech'
import type { Base, Faction, World, Ship } from './types'
import { record, clamp } from './core'

type Loan = {
  lender: string
  borrower: string
  balance: number
  missed: number
  months: number
}
export type Institutions = {
  risk: number
  pool: number
  premiums: number
  claims: number
  losses: number
  loan?: Loan
  defaults: number
  repaid: number
  cohort?: { people: number; due: number }
  graduates: number
  tuition: number
  ai: number
  safety: boolean
  autonomy: boolean
  computing: number
  ready: boolean
}
export function accounts(b: Base): Institutions {
  return (b.institutions ??= layOutInstitutions({
    risk: 0,
    pool: 0,
    premiums: 0,
    claims: 0,
    losses: 0,
    defaults: 0,
    repaid: 0,
    graduates: 0,
    tuition: 0,
    ai: 0,
    safety: false,
    autonomy: false,
    computing: 0,
    ready: false,
  }))
}
const carrier = '商業・生活支援'
const trainer = '教育・職業訓練'
export function underwriting(w: World, s: Ship) {
  delete s.cover
  if (s.kind !== 'cargo' || s.travel || !s.originId) return
  const b = w.bases[s.originId],
    x = b?.businesses?.[carrier]
  if (!x || b.ownerId !== s.ownerId || x.arrears || jobFields.stateCode(x) === jobFields.closedState) return
  const a = accounts(b)
  let value =
    (s.contract?.procurement ?? s.quote?.procurement ?? 0) +
    (shipNumber(s, 'freightCr') ?? 0) * 0.25
  if (s.parcels) for (const p of s.parcels) value += p.contract.procurement ?? 0
  const rate = Math.min(0.35, 0.008 + 1.25 * (shipNumber(s, 'risk') ?? 0) + 0.16 * a.risk)
  const coverable = Math.min(
    1,
    (jobFields.workers(b.businesses?.['金融・保険']) ?? 0) /
      Math.max(1, b.population * 0.001),
  )
  const limit = Math.min(
    0.8 * value * coverable,
    (Math.max(0, x.reserves) * 0.04) / rate,
  )
  if (!(limit > 0)) return
  const premium = rate * limit
  x.reserves -= premium
  a.pool += premium
  a.premiums += premium
  s.cover = { base: b.id, limit, premium }
}
export function reportLoss(w: World, s: Ship) {
  const b = w.bases[s.cover?.base ?? s.originId ?? '']
  if (!b) return
  const a = accounts(b)
  a.risk = Math.min(1, a.risk + 0.24)
  a.losses++
  if (!s.cover) return
  const x = b.businesses?.[carrier]
  if (x && jobFields.stateCode(x) !== jobFields.closedState) {
    const payment = Math.min(s.cover.limit, a.pool)
    a.pool -= payment
    a.claims += payment
    x.reserves += payment
  }
  delete s.cover
}
export function recordDefault(w: World, b: Base, loan: Loan) {
  record(
    w,
    'crisis',
    b.name +
      'の' +
      loan.borrower +
      'が開発融資を返済できず、' +
      loan.lender +
      'が残債を償却',
    [b.ownerId, b.id],
    b.bodyId,
  )
}
function credit(w: World, b: Base, a: Institutions) {
  const shops = b.businesses!
  // Later profits restore the record of a firm that once failed to repay.
  for (const name in shops) {
    const x = shops[name]
    if (x.badDebt && branchFacts.profit(x) > 0) {
      x.badDebt -= branchFacts.profit(x)
      if (!(x.badDebt > 0)) x.badDebt = undefined
    }
  }
  const loan = a.loan
  if (loan) {
    const x = shops[loan.borrower],
      bank = shops[loan.lender]
    if (x && bank && jobFields.stateCode(x) !== jobFields.closedState && jobFields.stateCode(bank) !== jobFields.closedState) {
      const interest = loan.balance * 0.0025
      const due = interest + loan.balance / Math.max(1, 36 - loan.months++)
      const paid = x.arrears ? 0 : Math.min(due, Math.max(0, x.reserves) * 0.08)
      x.reserves -= paid
      bank.reserves += paid
      a.repaid += paid
      loan.balance += interest - paid
      loan.missed = paid < due * 0.5 ? loan.missed + 1 : 0
      if (loan.balance < 1e-8) {
        a.loan = undefined
        return
      }
      if (loan.missed < 12 && loan.months < 60) return
    }
    a.defaults += loan.balance
    if (x) x.badDebt = (x.badDebt ?? 0) + loan.balance
    recordDefault(w, b, loan)
    a.loan = undefined
    return
  }
  const bank = shops['金融・保険']
  if (
    !bank ||
    branchFacts.profit(bank) <= 0 ||
    bank.arrears ||
    bank.subsidy ||
    jobFields.stateCode(bank) !== jobFields.runningState
  )
    return
  for (const name in shops) {
    const x = shops[name]
    const firmCapacity = branchFacts.capacity(x)
    if (
      name === '金融・保険' ||
      !firmCapacity ||
      x.arrears ||
      x.badDebt ||
      jobFields.stateCode(x) !== jobFields.reducedState ||
      branchFacts.losses(x) > 5 ||
      x.reserves >= firmCapacity * 0.3
    )
      continue
    const amount = Math.min(firmCapacity * 0.3, bank.reserves * 0.03)
    if (amount <= 0) continue
    bank.reserves -= amount
    x.reserves += amount
    a.loan = {
      borrower: name,
      lender: '金融・保険',
      balance: amount,
      months: 0,
      missed: 0,
    }
    break
  }
}
export function institutions(w: World, b: Base, f: Faction) {
  const shops = b.businesses,
    p = b.plant,
    school = b.academy
  if (!shops || !p || !school || !b.population || b.status === 'abandoned')
    return
  const a = accounts(b)
  a.risk = Math.min(1, a.risk * 0.972 + (b.blockade ? 0.08 : 0))
  a.ready =
    localTech(b, f).weapons >= 3 && b.stock.energy > b.reserves.energy * 0.2
  a.autonomy = b.kind === 'colony' && f.values.autonomy >= 50 && b.identity > 35
  if (a.autonomy) b.unrest = Math.max(0, b.unrest - 0.15)
  a.safety =
    localTech(b, f).medicine >= 2 &&
    !!jobFields.workers(shops['医療']) &&
    b.stock.energy > 0
  if (a.safety) b.damage = Math.max(0, b.damage - 0.0004)
  credit(w, b, a)
  const employer = shops[carrier],
    teacher = shops[trainer]
  if (a.cohort && w.day >= a.cohort.due) {
    const count = Math.max(
      0,
      Math.min(
        a.cohort.people,
        school.force - school.engineers - school.scientists - school.skilled,
      ),
    )
    school.skilled += count
    a.graduates += count
    a.cohort = undefined
  }
  if (
    !a.cohort &&
    jobFields.workers(teacher) &&
    branchFacts.profit(employer) > 0 &&
    !employer.arrears &&
    b.labor?.unemployed
  ) {
    const fee = Math.max(0.01, b.labor.reference * 2)
    const count = Math.floor(
      Math.min(
        b.labor.unemployed * 0.025,
        jobFields.workers(teacher)! * 0.02,
        (employer.reserves * 0.003) / fee,
        school.force - school.engineers - school.scientists - school.skilled,
      ),
    )
    if (count > 0) {
      const cost = count * fee
      employer.reserves -= cost
      teacher.reserves += cost
      a.tuition += cost
      a.cohort = { people: count, due: w.day + 180 }
    }
  }
  // Compute infrastructure uses real components, power and qualified staff.
  const prior = a.ai
  const capacity = Math.min(
    jobFields.workers(shops.情報通信) ?? 0,
    school.engineers,
    school.force * 0.002,
  )
  a.ai = 0
  a.computing = 0
  if (localTech(b, f).automation >= matchingEfficiency[3] && capacity > 0) {
    const units = Math.max(
      0,
      Math.min(
        capacity,
        p.stock[24] * 100,
        Math.max(0, b.stock.energy - b.reserves.energy * 0.2) * 5,
      ),
    )
    a.ai =
      (((efficiencyGrade(localTech(b, f).automation) - 1) / 1.5) * units) /
      Math.max(1, school.force * 0.002)
    a.computing = units
    // Daily flows update the site between plant closings. Debit the same
    // balance that limited computing above, even when no parts were available.
    p.stock[2] = b.stock.energy
    for (const i of [2, 24]) {
      const q = units * (i === 2 ? 0.2 : 0.01)
      p.stock[i] = Math.max(0, p.stock[i] - q)
      p.inputs[i] += q
      p.used[i] += q
    }
    b.stock.energy = p.stock[2]
  }
  if (prior > 0.5 && a.ai < 0.1) b.damage = clamp(b.damage + 0.002, 1)
}
