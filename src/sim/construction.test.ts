import { it, expect } from 'vitest'
import { createWorld, resources } from './index'
import { found } from './economy'
import { workRate, installWorks } from './construction'
import { monthlyMaintenance, nextInvestment } from './facilities'
import { recruit } from './labor'
import { buildMonth, supplySite } from './siteFixture'
import { jobUnits } from './building'
import { material } from './materialId'

it('raises wage offers under sustained hiring pressure and slows a fully staffed market only when labour is tight', () => {
  const w = createWorld(2026),
    b = w.bases.b0
  // Isolate labour pressure from delivery delays in the initial economy.
  b.infrastructure!.coverage = 1
  recruit(b, 1)
  b.labor!.unemployment = 0
  b.labor!.staffingGapRate = 0.18
  const slack = structuredClone(b)
  slack.labor!.unemployment = 0.08
  expect(workRate(b)).toBeCloseTo(0.6)
  expect(workRate(slack)).toBe(1)
  recruit(b, 1)
  recruit(slack, 1)
  expect(b.businesses![b.facilities[0].type].wage!).toBeGreaterThan(
    slack.businesses![b.facilities[0].type].wage!,
  )
})
it('spends materials only for actual progress, including the last partial installment and financed repair', () => {
  const w = createWorld(2026),
    f = w.factions.f0
  const b = found(w, f, 'colony', 'mars', '整備港', 10000)
  recruit(b, 1)
  b.labor!.unemployment = 0
  b.labor!.staffingGapRate = 0.15
  const quote = nextInvestment(b, f)!
  supplySite(b)
  const shelf = 2000
  b.plant!.stock[material] = shelf
  const start = { ...b.stock }
  let maintenance = 0
  for (let i = 0; i < quote.months * 2; i++) {
    if (i === 1) {
      b.externalInvestment = 100
      installWorks(b)
      expect(workRate(b)).toBeGreaterThan(0.6)
      b.damage = 0.02
    }
    maintenance += monthlyMaintenance(b, f).metal
    buildMonth(w, b, f)
    if (i === 0) expect(b.construction?.spentMonths).toBeCloseTo(0.6)
    if (i === 1) expect(b.damage).toBeLessThan(0.02)
    if (!b.construction) break
    w.day += 30
  }
  expect(b.construction).toBeUndefined()
  // Work at 99% is accepted as finished, so a little may never be bought.
  const used = shelf - b.plant!.stock[material]
  expect(used).toBeLessThan(jobUnits(quote) * 1.000001)
  expect(used).toBeGreaterThan(jobUnits(quote) * 0.98999)
  expect(start.metal - b.stock.metal).toBeCloseTo(maintenance)
  for (const key of resources) expect(b.stock[key]).toBeGreaterThanOrEqual(0)
})
