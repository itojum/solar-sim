import test from 'node:test'
import assert from 'node:assert/strict'
import { closingTimes, stages } from './era-stats.mjs'

test('reports the median, nearest ranks and count without modifying the input', () => {
  const times = [8, 1, 7, 3]
  assert.deepEqual(closingTimes(times), { n: 4, median: 5, p95: 8, p99: 8, max: 8 })
  assert.equal(times[0], 8)
  assert.equal(closingTimes([]).median, null)
  assert.equal(closingTimes(Array.from({ length: 100 }, (_, i) => i + 1)).p95, 95)
})

test('keeps nested market samples out of the parent and accounts for idle time', () => {
  const nodes = ['(root)', 'step', 'closeMonth', 'postMonthlySales', 'groundMarket',
    'trade', '(idle)'].map((functionName, id) => ({
      id, callFrame: { functionName }, children: id < 6 ? [id + 1] : [],
    }))
  const counts = stages({ nodes, samples: [1, 2, 3, 4, 5, 5, 6] })
  assert.equal(counts.groundMarket, 3)
  assert.equal(counts.postMonthlySales, 1)
  assert.equal(counts['(idle)'], 1)
  assert.equal(Object.values(counts).reduce((a, b) => a + b), 7)
})
