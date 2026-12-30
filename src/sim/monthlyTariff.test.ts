import { expect, it } from 'vitest'
import { marketEngine } from '../test/wasm'
import { setEngine } from '../wasm/engine'
import { productionMonth } from './accounts'
import { coldWorld, relationKey } from './index'
import { tariffWords, type TariffPlan } from './monthlyTariff'
import { tariff, tariffAllowed, withTariffBook } from './tariff'
import type { Faction, World } from './types'

const items = Array.from({ length: 40 }, (_, i) => i)
function adjust(f: Faction, value: number) {
  f.duties = {
    day: 0, periods: 1, balance: 0, gdp: 100,
    dependency: [], capacity: [], demand: [],
    adjustment: items.map(i => i === 15 ? value : 0),
  }
}
function fixture() {
  const w = coldWorld(2026)
  const a = w.factions.f0, b = w.factions.f1
  a.customsPartner = b.id
  b.customsPartner = a.id
  a.policy = '産業保護'
  b.policy = '自由貿易'
  w.relations[relationKey(a.id, b.id)] = 80
  adjust(a, 0.5)
  adjust(b, -0.2)
  const duty = {
    rate: 0.1, started: w.day, until: w.day + 30, reapplyAfter: 0,
    baseline: 1, recent: 2, outputBefore: 1, outputNow: 0.5,
  }
  a.safeguards = { 15: duty }
  b.safeguards = {
    15: { ...duty, rate: 0.3 }, 16: { ...duty, until: w.day },
    17: { ...duty, expired: true },
  }
  return w
}

function observe(plan: TariffPlan) {
  const used: string[] = []
  const consume = plan.consume
  plan.consume = world => {
    const lookup = consume(world)
    if (!lookup) return
    return id => {
      const tables = lookup(id)
      if (tables) used.push(id)
      return tables
    }
  }
  return used
}

function rates(w: World, from: string, to: string) {
  return {
    permitted: items.map(i => tariffAllowed(w, from, to, i)),
    parts: tariffAllowed(w, from, to, [34, 35, 36, 24]),
    rates: items.map(i => tariff(w, from, to, i)),
  }
}

it('月次1回の税率表を地上・船便の許可、輸出規制、協定の対象品目に共用する', ({ onTestFinished }) => {
  const w = fixture()
  const e = marketEngine()
  setEngine(e)
  onTestFinished(() => setEngine(undefined))
  const plan = productionMonth(w)!.tariffs!
  expect(plan.data.length).toBe(tariffWords(w))
  expect(plan.data.length).toBe(122 + 282 * Object.keys(w.factions).length)
  const used = observe(plan)
  // Treaty treatment and diplomatic changes are selected at auction opening.
  for (const [j, trust] of [-45, -25, 14, 15, 44, 45, 90, 95].entries())
    w.relations[relationKey('f' + (2 + j), 'f0')] = trust
  w.factions.f9.overlordId = 'f0'
  const side = { benefit: 1, balance: 0, stress: 0, share: 0, protected: [16], preferred: [15] }
  w.treaties = {}
  for (const [seller, level] of [['f5', 1], ['f6', 2]] as const)
    w.treaties[relationKey(seller, 'f0')] = {
      level, periods: 12, since: w.day, waitUntil: 0, reason: '',
      sides: { f0: side, [seller]: { ...side, protected: [15], preferred: [16] } },
    }
  const pairs = Array.from({ length: 10 }, (_, i) => ['f' + i, 'f0'])
  pairs.push(['f0', 'f5'], ['f0', 'f6'], ['f8', 'f1'])
  const expected = pairs.map(([seller, buyer]) => rates(w, seller, buyer))
  withTariffBook(w, () => {
    for (const [i, [seller, buyer]] of pairs.entries())
      expect(rates(w, seller, buyer)).toEqual(expected[i])
    expect(tariff(w, 'f1', 'f0', 37)).toBe(0)
    expect(tariff(w, 'f3', 'f0', 15)).toBe(0.65)
    expect(tariff(w, 'f5', 'f0', 15)).toBe(0.55 * 0.25 + 0.3)
    expect(tariff(w, 'f6', 'f0', 15)).toBe(0.3)
    expect(tariff(w, 'f8', 'f0', 15)).toBe(0.55)
    expect(tariffAllowed(w, 'f6', 'f0', 37)).toBe(false)
  }, plan)
  expect(used).toEqual(['f0', 'f5', 'f6', 'f1'])
  expect(plan.consume(w)).toBeUndefined()
  expect(e.production.runs).toBe(1)
})

it('同日再実行と税率変更時に古い税率を使わず、無関係な輸入国の計算だけ残す', ({ onTestFinished }) => {
  const w = fixture()
  setEngine(marketEngine())
  onTestFinished(() => setEngine(undefined))
  const old = productionMonth(w)!.tariffs!
  const plan = productionMonth(w)!.tariffs!
  expect(old.consume(w)).toBeUndefined()
  w.factions.f1.safeguards![15].rate = 0.05
  w.factions.f2.policy = '自給優先'
  adjust(w.factions.f2, 0.45)
  w.relations[relationKey('f0', 'f3')] = 90
  const used = observe(plan)
  const pairs = [['f3', 'f0'], ['f0', 'f2'], ['f0', 'f3']]
  const expected = pairs.map(([seller, buyer]) => rates(w, seller, buyer))
  withTariffBook(w, () => {
    for (const [i, [seller, buyer]] of pairs.entries())
      expect(rates(w, seller, buyer)).toEqual(expected[i])
    expect(tariff(w, 'f3', 'f0', 15)).toBe(0.55 * 0.5 + 0.1)
  }, plan)
  expect(used).toEqual(['f3'])
})
