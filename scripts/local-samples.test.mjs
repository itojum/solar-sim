import { compare } from './compare-samples.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import { samples } from './local-samples.mjs'

const map = { findEntry: () => ({ originalSource: '../../src/sim/example.ts' }) }
const frame = { url: 'file:///tmp/sim.mjs', functionName: 'work$2', lineNumber: 7, columnNumber: 3 }
const key = 'src/sim/example.ts work'

test('inclusive CPU hits count a recursive function once and retain runtime frames', () => {
  const nodes = [
    { id: 1, callFrame: frame, hitCount: 1, children: [3] },
    { id: 3, callFrame: frame, hitCount: 2, children: [5] },
    { id: 5, callFrame: { url: '', functionName: 'runtime' }, hitCount: 3 },
  ]
  const result = samples({ nodes }, 'cpu', map)
  assert.equal(result.total, 6)
  assert.equal(result.self[key], 3)
  assert.equal(result.inclusive[key], 6)
  assert.equal(result.inclusive['runtime runtime'], 3)
})

test('allocation bytes use nested children, no CPU hit counts', () => {
  const head = { callFrame: frame, selfSize: 20, children: [
    { callFrame: { ...frame, functionName: 'inner' }, selfSize: 32 },
  ] }
  const result = samples({ head }, 'heap', map)
  assert.equal(result.total, 52)
  assert.equal(result.self[key], 20)
  assert.equal(result.inclusive[key], 52)
  assert.throws(() => samples({ head: { callFrame: frame, selfSize: 0 } }, 'heap', map))
})

test('local comparisons reject mismatched histories, worlds and conditions', () => {
  const row = { history: 'same', world: 'same', months: 2, total: 1024, gcCount: 1,
    gcElapsedMs: 2, self: { test: 3 }, inclusive: { test: 4 } }
  const a = { cpu: row, heap: row, node: 'v24', seed: 0, days: 60, warm: 60,
    cpuIntervalUs: 250, heapIntervalBytes: 32768 }
  assert.match(compare(a, a, ['test']), /3 \/ 4 \/ 0/)
  for (const b of [{ seed: 1 }, { heap: { ...row, history: 'other' } },
    { cpu: { ...row, world: 'other' } }])
    assert.throws(() => compare(a, { ...a, ...b }, ['test']))
})
