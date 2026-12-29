import { test } from 'node:test'
import assert from 'node:assert/strict'
import { companyStats } from './company-stats.mjs'

test('workshop ownership, installed capacity and production can diverge', () => {
  const lots = [
    { owner: '', units: 5, weight: 4, made: 40 },
    { owner: 'a', units: 3, weight: 4, made: 0, stopped: true },
    { owner: 'b', units: 2, weight: 2, made: 10 },
  ]
  const world = { bases: { b: { plots: { factory: { item: 1, lots } } } } }
  const row = companyStats(world)
  assert.equal(row.hhi, 3800)
  assert.equal(row.capacityHhi, 3600)
  assert.equal(row.outputHhi, 6800)
  assert.equal(row.paused, 3)
  for (const lot of lots) lot.made = 0
  assert.equal(companyStats(world).outputHhi, null)
})
