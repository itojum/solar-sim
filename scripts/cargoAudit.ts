import { withCargoAudit, type CargoAudit } from '../src/sim/credit'
import { factoryFor, factoryItems } from '../src/sim/factories'
import { batchQuote, products } from '../src/sim/products'
import { cargoShare } from '../src/sim/sales'
import { START_DAY } from '../src/sim/core'
import type { Agreement } from '../src/sim/agreements'
import type { Base, Business, World } from '../src/sim/types'
import type { Payment } from '../src/sim/paymentPlan'
import { step } from '../src/sim/index'
export { createWorld, bodyNames } from '../src/sim/index'

type Stage = 'inquiry' | 'confirmed' | 'afloat' | 'stock'
type Cohort = {
  period: number
  stage: Stage
  draws: number
  principal: number
  repaid: number
  writtenOff: number
  open: number
}
type Lot = { row: Cohort; left: number }

// One additional draw is a new vintage, even when the bank uses a single
// running account. Use the actual loan object so that bank mergers are safe.
export class Vintages {
  rows = new Map<string, Cohort>()
  private lots = new Map<object, Lot[]>()
  draw(loan: object, period: number, stage: Stage, amount: number) {
    const key = period + '|' + stage
    let row = this.rows.get(key)
    if (!row) {
      row = {
        period,
        stage,
        draws: 0,
        principal: 0,
        repaid: 0,
        writtenOff: 0,
        open: 0,
      }
      this.rows.set(key, row)
    }
    row.draws++
    row.principal += amount
    row.open += amount
    let q = this.lots.get(loan)
    if (!q) this.lots.set(loan, (q = []))
    q.push({ row, left: amount })
  }
  settle(loan: object, amount: number, loss: boolean) {
    const q = this.lots.get(loan)
    while (q?.length && amount > 0) {
      const lot = q[0]
      const used = Math.min(lot.left, amount)
      lot.row[loss ? 'writtenOff' : 'repaid'] += used
      lot.row.open -= used
      lot.left -= used
      amount -= used
      if (!lot.left) q.shift()
    }
    if (amount > 1e-6) throw new Error('Unmatched cargo principal ' + amount)
    if (!q?.length) this.lots.delete(loan)
  }
  check(w: World) {
    let outstanding = 0
    for (const f of Object.values(w.factions))
      for (const l of f.bank?.book ?? [])
        if (l.cargo && !l.pit) outstanding += l.balance
    let tracked = 0
    for (const [loan, q] of this.lots) {
      const left = q.reduce((sum, v) => sum + v.left, 0)
      if (left <= 1e-9) this.lots.delete(loan)
      tracked += left
    }
    if (Math.abs(tracked - outstanding) > 1e-5 + 1e-10 * outstanding)
      throw new Error('Cargo book mismatch ' + (tracked - outstanding))
  }
}

export function stage(
  b: Base,
  name: string,
  port?: Map<number, Payment>,
): Stage {
  let result: Stage = 'stock'
  for (const i of factoryItems(name)) {
    const p = port?.get(i)
    if ((p?.afloat ?? 0) > 0 && cargoShare(b, i) > 0) return 'afloat'
    if (p?.ordered) result = 'confirmed'
    else if (result === 'stock' && (p?.waiting || b.plant?.inquiries?.[i]))
      result = 'inquiry'
  }
  return result
}

function outcomes() {
  return {
    cleared: 0,
    writtenOff: 0,
    exited: 0,
    open: 0,
    periods: 0,
    max: 0,
    clearedPeriods: 0,
    sixPlus: 0,
  }
}
export class WageSpells {
  counts = outcomes()
  private active = new Map<
    Business,
    { length: number; loss: number; seen: number }
  >()
  observe(x: Business, period: number) {
    if (!((x.arrears ?? 0) > 0)) return
    const prev = this.active.get(x)
    if (!prev)
      this.active.set(x, {
        length: 1,
        loss: x.writtenOffWages ?? 0,
        seen: period,
      })
    else {
      prev.length++
      prev.seen = period
    }
    this.counts.periods++
    const length = this.active.get(x)!.length
    if (length === 6) this.counts.sixPlus++
    this.counts.max = Math.max(this.counts.max, length)
  }
  close(period: number) {
    for (const [x, p] of this.active)
      if (p.seen !== period) {
        if ((x.writtenOffWages ?? 0) > p.loss) this.counts.writtenOff++
        else if (x.arrears || x.state === '閉鎖') this.counts.exited++
        else {
          this.counts.cleared++
          this.counts.clearedPeriods += p.length
        }
        this.active.delete(x)
      }
    this.counts.open = this.active.size
  }
}

const ratio = (n: number, d: number) => (d > 0 ? n / d : null)
export class Deliveries {
  private prior = new WeakMap<
    Agreement,
    { ordered: number; delivered: number; transit: number; misses: number }
  >()
  items = new Map<
    number,
    {
      ordered: number
      delivered: number
      transit: number
      missed: number
      blocked: number
      materials: number
      short: number
    }
  >()
  observe(a: Agreement, b: Base, gap: boolean) {
    let row = this.items.get(a.item)
    if (!row) {
      row = {
        ordered: 0,
        delivered: 0,
        transit: 0,
        missed: 0,
        blocked: 0,
        materials: 0,
        short: 0,
      }
      this.items.set(a.item, row)
    }
    const old = this.prior.get(a)
    row.ordered += a.ordered - (old?.ordered ?? 0)
    row.delivered += a.delivered - (old?.delivered ?? 0)
    row.transit += a.inTransit - (old?.transit ?? 0)
    if (a.misses > (old?.misses ?? 0)) {
      row.missed++
      if (a.reason === '封鎖中') row.blocked++
      if (gap) row.short++
      const p = b?.plant
      if (p && factoryFor(a.item)) {
        const missing = Math.max(0, a.quantity - p.stock[a.item])
        if (missing > 0 && batchQuote(b, a.item, missing).quantity < missing)
          row.materials++
      }
    }
    this.prior.set(a, {
      ordered: a.ordered,
      delivered: a.delivered,
      transit: a.inTransit,
      misses: a.misses,
    })
  }
  report() {
    return Array.from(this.items, ([i, r]) => ({
      item: products[i].name,
      ...r,
      fill: ratio(r.delivered, r.ordered - r.transit),
    }))
  }
}

export function study(w: World, unrestricted = false) {
  const loans = new Vintages(),
    wages = new WageSpells(),
    orders = new Deliveries()
  const gaps = new Set<string>()
  const period = () => Math.ceil((w.day - START_DAY) / 30)
  const observer: CargoAudit = {
    unrestricted,
    draw(l, b, name, amount, p) {
      loans.draw(l, period(), stage(b, name, p), amount)
    },
    settle(l, amount, loss) {
      loans.settle(l, amount, loss)
    },
    shortage(b, name) {
      gaps.add(b.id + '|' + name)
    },
  }
  return {
    step() {
      withCargoAudit(observer, () => step(w))
      if (w.accountsDay !== w.day) return
      const n = period()
      for (const b of Object.values(w.bases)) {
        if (b.unmanned || b.status === 'abandoned') continue
        for (const x of Object.values(b.businesses ?? {})) wages.observe(x, n)
      }
      wages.close(n)
      for (const a of Object.values(w.agreements ?? {}))
        orders.observe(
          a,
          w.bases[a.from],
          gaps.has(a.from + '|' + factoryFor(a.item)),
        )
      gaps.clear()
      loans.check(w)
    },
    report() {
      const cr = w.usdPerCr ?? 1
      const cohorts = Array.from(loans.rows.values(), (r) => ({
        ...r,
        principal: r.principal * cr,
        repaid: r.repaid * cr,
        writtenOff: r.writtenOff * cr,
        open: Math.max(0, r.open * cr),
        rate: ratio(r.writtenOff, r.principal),
      }))
      const stages: Record<
        string,
        {
          principal: number
          writtenOff: number
          repaid: number
          open: number
          draws: number
        }
      > = {}
      for (const r of cohorts)
        for (const key of [r.stage, 'all']) {
          const s = (stages[key] ??= {
            principal: 0,
            writtenOff: 0,
            repaid: 0,
            open: 0,
            draws: 0,
          })
          for (const k of [
            'principal',
            'writtenOff',
            'repaid',
            'open',
            'draws',
          ] as const)
            s[k] += r[k]
        }
      const items = orders.report()
      const valid = items.flatMap((r) => (r.fill === null ? [] : [r.fill]))
      return {
        unrestricted,
        periods: Math.floor((w.day - START_DAY) / 30),
        stages,
        wages: wages.counts,
        items,
        meanFill: ratio(
          valid.reduce((a, b) => a + b, 0),
          valid.length,
        ),
        cohorts,
      }
    },
  }
}
