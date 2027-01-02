import assert from 'node:assert/strict'
import test from 'node:test'
import { records } from './bench-pairs.mjs'
import { screen, summarize } from './bench-repeat.mjs'

function example(options = {}, changes = {}) {
  const env = { node: 'v24', v8: '13', platform: 'linux', arch: 'x64',
    revisions: ['a'.repeat(40), 'a'.repeat(40)], runner: 'b'.repeat(40), run: '1' }
  const settings = { days: 3653, years: 10, mode: 'worker', rounds: 4,
    warmup: 1096, aa: true, together: false, allowChanges: false, ...options }
  const value = { cpuUs: 100, progressUs: 80, wallUs: 99, verified: 120,
    sent: 120, ready: 118, reused: 8000, hash: 'f'.repeat(64),
    economy: Array(Math.floor(settings.days / 30)).fill({ pop: 10 }) }
  const rows = (settings.together ? [3] : [2026, 0, 1, 3]).map(seed => ({ seed,
    pairs: Array.from({ length: settings.rounds }, () => [value, { ...value, ...changes }]) }))
  return records(rows, settings, env)
}

test('A/A records actual rotation, warmup, and unrounded times without carrying world data', () => {
  const job = example({}, { cpuUs: 101.234 })
  assert.equal(job.pairs.length, 16)
  assert.deepEqual(job.pairs.slice(4, 8).map(p => p.seed), [0, 1, 3, 2026])
  assert.ok(job.pairs.slice(4, 8).every(p => p.warmupSeed === 0))
  assert.equal(job.pairs.filter(p => p.seed === 0 && p.order === 'BA').length, 2)
  assert.equal(job.pairs[0].b.cpuUs, 101.234)
  assert.equal(job.pairs[0].a.economy, undefined)
  assert.match(summarize([job]), /\+1\.2%.*16\/16/)
  assert.doesNotMatch(summarize([job]), /短縮候補/)
})

test('time and worker checks do not silently accept missing observations', () => {
  assert.throws(() => example({}, { cpuUs: NaN }))
  assert.throws(() => example({}, { verified: 119 }))
  assert.throws(() => example({}, { economy: [] }))
  for (const edit of [d => d.pairs.pop(), d => d.pairs[1].order = 'AB',
    d => d.pairs[2].b.memory = 'copy', d => d.pairs[0].a.verified = 0,
    d => d.env.revisions[1] = 'e'.repeat(40)]) {
    const job = example()
    edit(job)
    assert.throws(() => summarize([job]))
  }
})

test('monthly or final differences and relaxed comparisons preclude a speed decision', () => {
  for (const change of [{ hash: 'c'.repeat(64) }, { economy: Array(121).fill({ pop: 11 }) }]) {
    const job = example({ aa: false }, { cpuUs: 90, ...change })
    assert.match(summarize([job]), /判定対象外/)
  }
  assert.match(summarize([example({ aa: false, allowChanges: true })]), /判定対象外/)
})

test('independent runs retain the practical threshold and reject inconsistent runs', () => {
  const a = example({ aa: false }, { cpuUs: 97 })
  const b = example({ aa: false }, { cpuUs: 93 })
  b.env.run = '2'
  assert.match(summarize([a, b]), /短縮は未確認/)
  assert.match(summarize([b]), /短縮候補/)
  assert.throws(() => summarize([a, a]))
  b.env.node = 'other'
  assert.throws(() => summarize([a, b]))
})

test('simultaneous 200-year runs have no warmup and no leading side', () => {
  const job = example({ days: 73050, years: 200, rounds: 1, together: true })
  assert.equal(job.pairs[0].warmupDays, 0)
  assert.equal(job.pairs[0].order, 'concurrent')
  assert.match(summarize([job]), /— \| —/)
})

test('memory, parallel and sync keep distinct memory and execution arrangements', () => {
  for (const mode of ['memory', 'parallel', 'sync', 'worker-copy']) {
    const job = example({ aa: false, mode })
    assert.match(summarize([job]), /16\/16/)
  }
})

test('resumed pairs require the same checkpoint and complete counters', () => {
  const job = example({ warmup: 90, rounds: 1,
    save: { sha256: 'd'.repeat(64), day: 9862.5, offset: 6 } })
  job.seeds.length = job.pairs.length = 1
  assert.match(summarize([job]), /同一版/)
  const other = structuredClone(job)
  other.env.run = '2'
  other.settings.save.sha256 = 'e'.repeat(64)
  assert.throws(() => summarize([job, other]), /異なる条件/)
  job.settings.scans = true
  assert.throws(() => summarize([job]), /候補走査/)
})

test('screens only four comparable 50-year pairs using both strict thresholds', () => {
  const jobs = [2026, 0, 1, 3].map(seed => {
    const job = example({ days: 18263, years: 50, rounds: 1, together: true, aa: false },
      { cpuUs: 95 })
    job.pairs[0].seed = job.seeds[0] = seed
    return job
  })
  assert.match(screen(jobs.slice(1)), /4シード/)
  assert.throws(() => screen([jobs[0], jobs[0]]))
  jobs[0].pairs[0].b.cpuUs = 97
  assert.match(screen(jobs), /3\/4。200年/)
  jobs[1].pairs[0].b.cpuUs = 97
  assert.match(screen(jobs), /2\/4。予備条件/)
  jobs[0].pairs[0].b.cpuUs = 120
  jobs[1].pairs[0].b.cpuUs = 95
  assert.match(screen(jobs), /3\/4。予備条件/)
  jobs[0].env.run = '2'
  assert.throws(() => screen(jobs))
})
