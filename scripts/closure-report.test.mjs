import assert from 'node:assert/strict'
import test from 'node:test'
import { report } from './closure-report.mjs'

function sample() {
  return Array.from({ length: 49 }, (_, i) => ({
    id: 'b0',
    seed: 0,
    period: i + 1,
    closures: i === 12 || i === 20 ? [{ dismissed: 2 }, { dismissed: 1 }] : [],
    unemployment: i === 12 ? 1 : i === 13 ? 0.1 : 0,
    switches: i < 12 ? 0 : 1,
    taxCr: i < 12 ? 30 : 10,
    out: 2,
    incoming: i < 12 ? 0 : 2,
  }))
}
test('uses one complete window per town and excludes the closure month', () => {
  const result = report(sample())
  assert.equal(result.included, 1)
  assert.equal(result.repeated, 1)
  assert.deepEqual(
    result.counts.map((x) => x.higherUnemployment),
    [1, 0, 0],
  )
  assert.equal(result.persistent.higherUnemployment, 0)
  assert.equal(result.persistent.lowerTax, 1)
  assert.equal(result.persistent.moreSwitches, 1)
  assert.equal(result.studies[0].changes[0].netOut, -2)
  assert.equal(result.studies[0].changes[0].unemployment, 0.1 / 3)
})
test('does not fill missing periods or pool towns across seeds', () => {
  const rows = sample()
  const other = sample().map((r) => ({ ...r, seed: 1 }))
  const result = report([...rows.slice(1), ...other])
  assert.equal(result.excluded, 1)
  assert.equal(result.included, 1)
  assert.equal(result.studies[0].event.seed, 1)
  assert.throws(() => report([...rows, ...rows]), /Duplicate/)
})
