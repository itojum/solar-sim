import assert from 'node:assert/strict'
import test from 'node:test'
import { snapshot, statisticsReport } from './bench-stats.mjs'

test('isolates inhabited sites and sovereign accounts and preserves gross deficits', () => {
  const site = {
    bodyId: 'moon',
    population: 10,
    stock: { food: 1 },
    reserves: { food: 8 },
    merchants: -4,
    labor: { force: 10, unemployed: 2 },
    businesses: { 商社: { arrears: 3, state: '閉鎖' } },
  }
  const nation = {
    accounts: { real: 6, gdp: 5, imports: 3, exports: 4 },
    tradeWindow: [{ suppliers: { f1: { 1: 4, 2: 2 } } }],
    bank: {
      writeOff: 1,
      book: [{ merchant: 0, balance: 8, imports: [{ late: true, amount: 2 }] }],
    },
  }
  const world = {
    usdPerCr: 2,
    bases: {
      a: site,
      b: { ...site, merchants: 8, plant: { stock: { 31: 1 } } },
      c: { ...site, status: 'abandoned' },
      d: { ...site, unmanned: true },
    },
    chronicle: [{ text: '生命維持設備の停止により放棄された', bodyId: 'moon' }],
    factions: { a: nation, b: { ...nation, mergedInto: 'a' } },
  }
  const before = structuredClone(world)
  const row = snapshot(world, 20)
  assert.deepEqual(world, before)
  assert.deepEqual(row.bodies.moon, {
    name: 'moon',
    population: 20,
    inhabited: 2,
    abandoned: 1,
    unmanned: 1,
    foodShortages: 1,
    lifeSupportLosses: 1,
  })
  assert.equal(row.merchantDeficit, -8)
  assert.equal(row.merchantCash, 8)
  assert.equal(row.arrears.商社, 12)
  assert.equal(row.unemploymentPct, 20)
  assert.equal(row.goodsImports, 12)
  assert.equal(row.exports, 8)
  assert.equal(row.writeOff, 2)
  assert.equal(row.overdueImports, 4)
  const empty = snapshot(
    { ...world, bases: {}, chronicle: [], factions: {} },
    20,
  )
  assert.match(statisticsReport(0, [row], [empty]), /商社 \| 12 → 0/)
  assert.match(statisticsReport(0, [empty], [row]), /moon \| 0 → 20/)
})
