import test from 'node:test'
import assert from 'node:assert/strict'
import { closingTimes, eraVolumes, monthlyTraffic, stages } from './era-stats.mjs'

test('reports the median, nearest ranks and count without modifying the input', () => {
  const times = [8, 1, 7, 3]
  assert.deepEqual(closingTimes(times), { n: 4, mean: 4.75, median: 5, p95: 8, p99: 8, max: 8 })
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

test('partitions daily and sales branches without including the ground market', () => {
  const nodes = ['step', 'finishDay', 'emigrate', 'closeMonth', 'postMonthlySales',
    'withTariffBook', 'commerce', 'clearMarket', 'groundMarket', 'reviewLines']
    .map((functionName, id) => ({ id, callFrame: { functionName },
      children: [[1], [2, 3], [], [4], [5], [6], [7], [8, 9], [], []][id] }))
  const detail = {}
  const counts = stages({ nodes, samples: [2, 2, 3, 5, 8, 9] }, detail)
  assert.deepEqual(detail.step, { 'finishDay/emigrate': 2 })
  assert.deepEqual(detail.postMonthlySales, {
    'postMonthlySales/(self or wrappers)': 1, 'clearMarket/reviewLines': 1,
  })
  assert.equal(counts.groundMarket, 1)
})

test('separates daily presence from closing rows and resets only the interval', () => {
  const v = eraVolumes()
  const city = { population: 1, plots: { iron: { lots: [{}, { owner: 'c' }] } } }
  const w = { bases: { city, outpost: { unmanned: true, population: 2 } }, ships: {} }
  v.afterDay(w)
  v.closing(w)
  city.status = 'abandoned'
  w.ships.s = {}
  v.afterDay(w)
  v.closing(w)
  assert.deepEqual(v.take(), {
    baseDays: 4, inhabitedDays: 1, shipDays: 1, closings: 2,
    workplaces: 1, lots: 2, privateLots: 1,
  })
  v.afterDay(w)
  assert.deepEqual(v.take(), {
    baseDays: 2, inhabitedDays: 0, shipDays: 1, closings: 0,
    workplaces: 0, lots: 0, privateLots: 0,
  })
})

test('counts distinct shared, cloned and transferred storage before detachment across eras', () => {
  let clock = 1
  const traffic = monthlyTraffic(() => clock)
  const shared = new SharedArrayBuffer(64)
  const mask = new Uint32Array(2)
  const page = {
    input: { facts: { buffer: shared }, ids: new Uint32Array(shared, 4, 2),
      jobs: { mask }, other: new Uint8Array(5) },
    statements: { buffer: shared },
  }
  traffic.sent({ seq: 7, page }, [mask.buffer])
  structuredClone(mask, { transfer: [mask.buffer] })
  const first = traffic.take()
  assert.deepEqual(first.requests, { count: 1, sharedBytes: 64, transferredBytes: 8, clonedBytes: 5 })
  assert.equal(first.pending, true)
  assert.equal(first.roundTripMs.mean, null)
  clock = 9
  const offers = new ArrayBuffer(24)
  traffic.received({ seq: 7, computeMs: 2, page: { offers: { buffer: offers } } }, () => [offers])
  traffic.sent({ seq: 8, page: {} }, [])
  clock = 11
  traffic.received({ seq: 8, computeMs: 1, page: {} }, () => [])
  const next = traffic.take()
  assert.equal(next.requests.count, 1)
  assert.equal(next.replies.count, 2)
  assert.equal(next.replies.transferredBytes, 24)
  assert.equal(next.pending, false)
  assert.equal(next.roundTripMs.mean, 5)
  assert.equal(next.roundTripMs.p99, 8)
  assert.equal(next.computeMs.mean, 1.5)
  assert.equal(traffic.take().replies.count, 0)
})

test('rejects overlapping requests, stale replies and missing worker timings', () => {
  const traffic = monthlyTraffic()
  const request = { seq: 1, page: {} }
  traffic.sent(request, [])
  assert.throws(() => traffic.sent(request, []), /重複/)
  assert.throws(() => traffic.received({ seq: 2 }), /返信番号/)
  assert.throws(() => traffic.received(request), /計算時間/)
})
