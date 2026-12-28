import { it, expect } from 'vitest'
import { createWorld } from './index'
import { bookSale, closeAccounts } from './accounts'
import { relationKey } from './core'
import { shipParts } from './hull'
import { permitsTrade, reviewPolicies, standardTariff, tariff, withTariffBook } from './tariff'

function fixture() {
  const w = createWorld(2026),
    f = w.factions.f1,
    b = w.bases.b1
  for (const key in w.relations) w.relations[key] = 40
  for (const base of Object.values(w.bases))
    if (base.ownerId === f.id) {
      const p = base.plant!
      p.available!.fill(0)
      p.made.fill(0)
      p.used.fill(0)
      p.inputs.fill(0)
    }
  const p = b.plant!
  p.made[15] = 10
  p.price[15] = 100
  p.available![15] = 50
  p.used[15] = 30
  p.used[16] = 20
  function month(q: number) {
    w.day += 30
    for (const i of [15, 16]) bookSale(w, w.bases.b0, b, i, q, 1, 0)
    // Sell at cost, so that GDP is the output of the plant alone.
    for (const d of w.unposted!) d.landedCr = d.value + d.tariff
    closeAccounts(w)
    reviewPolicies(w)
  }
  return { w, f, b, month }
}
it('uses settled quantity, same-period GDP and spare capacity, then collects the adjusted rate', () => {
  const { w, f, b, month } = fixture()
  month(20)
  month(20)
  expect(f.duties).toBeUndefined()
  month(20)
  const d = f.duties!
  expect(d.gdp).toBeCloseTo(3000)
  expect(d.balance).toBeCloseTo(-120)
  expect(d.dependency[15]).toBeCloseTo(2 / 3)
  expect(d.adjustment[15]).toBeCloseTo(0.03)
  expect(d.adjustment[16]).toBeLessThan(0)
  const rate = standardTariff(f, 15) + 0.03
  expect(tariff(w, 'f0', 'f1', 15)).toBeCloseTo(rate)
  bookSale(w, w.bases.b0, b, 15, 4, 10, 0)
  expect(w.unposted!.at(-1)!.tariff).toBeCloseTo(rate * 40)
  w.relations[relationKey('f0', 'f1')] = 70
  expect(tariff(w, 'f0', 'f1', 15)).toBeCloseTo(rate)
})
it('uses a rolling 12-closing ratio, eases protection and forgets old imports', () => {
  const { f, month } = fixture()
  for (let i = 0; i < 3; i++) month(20)
  for (let i = 0; i < 9; i++) month(0)
  expect(f.duties!.balance).toBeCloseTo(-120)
  expect(f.duties!.gdp).toBeCloseTo(12000)
  expect(f.duties!.adjustment[15]).toBeCloseTo((0.2 * (0.01 / 0.08)) / 3)
  for (let i = 0; i < 3; i++) month(0)
  expect(f.tradeWindow).toHaveLength(12)
  expect(f.duties!.dependency[15]).toBe(0)
  expect(f.duties!.adjustment[15]).toBe(0)
})
it('counts deliveries beyond the display log and excludes internal sales, embargoes and blockaded capacity', () => {
  const { w, b, f, month } = fixture()
  b.blockade = 'f2'
  for (let i = 0; i < 100; i++) bookSale(w, w.bases.b0, b, 15, 1, 1, 0)
  bookSale(w, b, b, 15, 300, 1, 0)
  w.relations[relationKey('f0', 'f1')] = -60
  for (let i = 0; i < 3; i++) month(500)
  expect(f.duties!.balance).toBeCloseTo(-100)
  expect(f.duties!.dependency[15]).toBeCloseTo(100 / 130)
  expect(f.duties!.capacity[15]).toBe(0)
  expect(f.duties!.adjustment[15]).toBeLessThan(0)
})

it('screens a whole ship order and individual agreements at the same embargo thresholds as invoices', () => {
  const w = createWorld(2026)
  const seller = 'f0', buyer = 'f1'
  const key = relationKey(seller, buyer)
  for (const trust of [-40, 0, 14, 15, 44, 45, 90]) {
    w.relations[key] = trust
    const check = () => {
      const allowed = (i: number) => Number.isFinite(tariff(w, seller, buyer, i))
      expect(permitsTrade(w, seller, buyer, shipParts)).toBe(shipParts.every(allowed))
      expect(permitsTrade(w, buyer, buyer, shipParts)).toBe(true)
      for (let i = 0; i < 40; i++)
        expect(permitsTrade(w, seller, buyer, i)).toBe(allowed(i))
    }
    check()
    withTariffBook(w, check)
  }
})
