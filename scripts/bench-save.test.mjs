import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { benchPlugin, readSave, restore, scanCounts } from './bench-save.mjs'
import { measureMonthly } from './monthly-bench.mjs'
import { departureOverlap, overlapReport } from './bench-overlap.mjs'
import { closingPlugin, closingProfile, closingReport } from './bench-closings.mjs'

test('plain and compressed saves load independently and changes are rejected', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'bench-save-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const path = join(dir, 'input')
  const world = { seed: 0, day: 12.5, rngState: 0, plants: {}, bases: {}, factions: {} }
  const json = JSON.stringify({ version: 3, world })
  await writeFile(path, json)
  const first = await readSave(path)
  first.world.day++
  await writeFile(path, gzipSync(json))
  await assert.rejects(readSave(path, first.info.sha256), /変更/)
  const next = await readSave(path)
  assert.deepEqual(next.world, world)
  assert.throws(() => restore({ START_DAY: 0 }, next), /日付/)
  await writeFile(path, '{}')
  await assert.rejects(readSave(path), /version 3/)
})

test('mid-month resume excludes warmup and samples only actual closings', async () => {
  const world = { day: 6, factions: {}, bases: {} }
  let visits = 0
  const observed = []
  const slots = []
  const sim = {
    START_DAY: 0,
    regionalBooks: { prior: { packet: { branches: 1 } }, current: { packet: {} },
      ledger: { table: { page: { buffer: new ArrayBuffer(1) } } }, branchesReused: 1 },
    Monthly: class {
      advance(slot, run) {
        assert.equal(slot, world.day % 30)
        slots.push(slot)
        run()
      }
    },
    step(w) { w.day++; visits++ },
  }
  const timing = await measureMonthly(sim, '', world, 83, 'sync', null, null,
    { warmDays: 41, offset: 17, afterDay(w) { observed.push(w.day) }, reset() { visits = 0 } })
  assert.equal(world.day, 130)
  assert.equal(visits, 83)
  assert.deepEqual(observed, Array.from({ length: 83 }, (_, i) => i + 48))
  assert.equal(timing.economy.length, 3)
  assert.equal(slots[41], 17)
})

test('probes count actual visits including early break and reject stale markers', () => {
  const plugin = benchPlugin(false, true)
  const id = '/src/sim/migration.ts'
  const source = 'for (const target of sites) { if (target) break }'
  const run = new Function('globalThis', 'sites', plugin.transform(source, id))
  const counts = scanCounts()
  run({ __benchScans: counts }, [false, true, false])
  assert.equal(counts.localTargets, 2)
  assert.throws(() => plugin.transform('', id), /特定/)
  assert.throws(() => plugin.transform(source + source, id), /特定/)
  assert.throws(() => plugin.buildEnd(), /走査対象/)
})

test('overlap uses directed ports, inclusive waits and counts each civilian party once', () => {
  const tracker = departureOverlap()
  const leg = (depart, passengers = 0, targetId = 'B') => ({
    route: { from: 'earth', to: 'mars', depart }, originId: 'A', targetId,
    ...(passengers ? { travel: 'migration', passengers } : { trade: true }),
  })
  tracker.observe({ day: 1.5, ships: [
    leg(1.5, 10), leg(1, 30, 'C'), leg(1, 60, 'D'), leg(1), leg(1.5),
    { ...leg(1, 20), evacuation: true }, { ...leg(1, 20), travel: 'tour' },
    { ...leg(1, 20), originId: undefined }, { ...leg(1), originId: 'D', targetId: 'A' },
    { ...leg(1, 70), route: { from: 'earth', to: 'earth', depart: 1 } },
    leg(0.5, 20), leg(0.5, 0, 'D'), leg(2, 0, 'D'),
  ] })
  tracker.observe({ day: 8.5, ships: [leg(8.5, 0, 'C'), leg(1.5, 10)] })
  tracker.observe({ day: 32.5, ships: [leg(32.5, 0, 'D')] })
  const { tradeLegs, windows } = tracker.result(61.5)
  assert.equal(tradeLegs, 5)
  assert.deepEqual(windows.map(r => [r.waitDays, r.legs, r.matchedLegs, r.passengers, r.matchedPassengers]),
    [[0, 3, 1, 100, 10], [7, 3, 2, 100, 40], [30, 3, 2, 100, 40], [60, 3, 3, 100, 100]])
})

test('overlap excludes incomplete windows even with an early match', () => {
  const tracker = departureOverlap()
  const leg = { route: { from: 'a', to: 'b', depart: 4 }, originId: 'A', targetId: 'B' }
  tracker.observe({ day: 4, ships: [{ ...leg, trade: true }, { ...leg, travel: 'migration', passengers: 12 }] })
  const overlap = tracker.result(10)
  assert.deepEqual(overlap.windows.map(r => r.legs), [1, 0, 0, 0])
  const report = overlapReport(0, 1, [{ overlap }, { overlap }])
  assert.match(report, /12\/12（100.00%）/)
  assert.match(report, /対象なし/)
})

test('matches a later liner for cargo, relaxing only domestic boarding for migrants', () => {
  const d = departureOverlap()
  const leg = { originId: 'A', targetId: 'B', ownerId: 'x', route: { from: 'a', to: 'b', depart: 1 } }
  d.observe({ day: 1, ships: [{ ...leg, trade: true }] })
  const liner = { ...leg, route: { ...leg.route, depart: 3 }, passengers: 100, travel: 'migration' }
  d.observe({ day: 3, ships: [{ ...liner, passengerHomeId: 'Z', parcels: [{}] },
    { ...liner, ownerId: 'y' }, { ...liner, travel: undefined, passengers: 0, originId: 'C', trade: true }] })
  const result = d.result(100)
  assert.equal(result.cargo[1].matchedLegs, 1)
  assert.equal(result.nearby[0].matchedPassengers, 100)
  assert.equal(result.windows[1].matchedLegs, 0)
  assert.deepEqual(result.actual, { mixedLegs: 1, mixedPassengers: 100, feederLegs: 1, feederPassengers: 100 })
})

test('monthly phase diagnostics use non-overlapping intervals and reject missing samples', () => {
  let time = 0
  const profile = closingProfile(() => time)
  const keys = ['production', 'services', 'households', 'institutions', 'commerce',
    'exports', 'accounts', 'finance', 'people', 'policy', 'end']
  function month(duration) {
    for (const key of keys) {
      profile.mark(key)
      time += duration
    }
  }
  month(1)
  month(2)
  const closings = profile.result(2)
  assert.deepEqual(closings.metrics.total, { sum: 30, median: 15, max: 20 })
  assert.match(closingReport(0, 1, [{ closings }, { closings }]), /10.0%/)
  for (let i = 3; i <= 100; i++) month(i)
  assert.equal(profile.result(100).metrics.services.p95, 95)
  assert.throws(() => profile.result(99), /決算回数/)
  assert.throws(() => profile.mark('commerce'), /順序/)
  assert.throws(() => closingPlugin().transform('', '/src/sim/index.ts'), /境界/)
})

test('counts the actual employment path including fallback and equipment quotes', () => {
  const plugin = benchPlugin(false, true)
  const source = plugin.transform(`
    function recruit(review) {
      const logTools = 0, occupied = 1
      const alternatives = Math.exp((0.5 * logTools) / Math.max(1, occupied))
    }
    function renew(fallback) {
      if (fallback) return recruit()
      reconcileWorkforce(b, force)
    }
    recruit({ region: { market: {} } })
    renew(true)
    renew(false)
  `, '/src/sim/labor.ts')
  const quotes = plugin.transform(`
    const groups = methodGroups(name)
  `, '/src/sim/methods.ts')
  const counts = scanCounts()
  const noop = () => {}
  new Function('globalThis', 'b', 'reconcileWorkforce', 'force', 'methodGroups', 'name',
    source + quotes)({ __benchScans: counts }, {}, noop, 10, noop, '医療')
  assert.equal(counts.hiringReviews, 2)
  assert.equal(counts.regionalOffers, 1)
  assert.equal(counts.regionalPrices, 1)
  assert.equal(counts.renewedShifts, 1)
  assert.equal(counts.equipmentQuotes, 1)
})

test('detail intervals accumulate across regions, include skipped markets as zero and reset monthly', () => {
  let time = 0
  const p = closingProfile(() => time)
  p.mark('production')
  assert.throws(() => p.detail('commerceFleet'), /区間/)
  for (const key of ['district', 'employment', 'funding', 'employment', 'funding', 'firms']) {
    time++
    p.detail(key)
  }
  time++
  for (const k of ['services', 'households', 'institutions', 'commerce']) p.mark(k)
  time += 3
  p.detail('commerceGround')
  time += 4
  p.detail('commerceFleet')
  time++
  for (const k of ['exports', 'accounts', 'finance', 'people', 'policy', 'end']) p.mark(k)
  for (const k of ['production', 'services', 'households', 'institutions', 'commerce',
    'exports', 'accounts', 'finance', 'people', 'policy', 'end']) p.mark(k)
  const { metrics: m } = p.result(2)
  assert.deepEqual(m.employment, { sum: 2, median: 1, max: 2 })
  assert.equal(m.production.sum, 7)
  assert.equal(m.commerce.sum, 8)
  assert.equal(m.commerceGround.sum, 4)
  assert.equal(m.commerceBids.sum, 0)
  assert.equal(m.total.sum, 15)
  assert.throws(() => closingPlugin().transform('', '/src/sim/commerce.ts'), /境界/)
})

test('ground contract counters follow the chosen index including skipped entries', () => {
  for (const list of ['bucket.ids', 'candidates']) {
    const floor = list === 'bucket.ids'
      ? 'function pricedOut(ask: number, bid: number, baseFreight: number) {} pricedOut(3, 3, 1); pricedOut(1, 3, 1);'
      : 'function deliveredFloor(ask: number, baseFreight: number) {} deliveredFloor(1, 1); deliveredFloor(-1, 1);'
    const code = benchPlugin(false, true).transform(
      floor + 'for (const id of ' + list + ') { if (!id) continue; break }',
      '/src/sim/groundIndex.ts',
    )
    const counts = scanCounts()
    const rows = [0, 1, 2]
    new Function('globalThis', 'bucket', 'candidates', code.replaceAll(': number', ''))(
      { __benchScans: counts }, { ids: rows }, rows,
    )
    assert.equal(counts.groundRoutes, 2)
    assert.equal(counts.groundFloors, 1)
  }
})

test('counts both passes over payment routes on older builds and rejects a third', () => {
  const plugin = benchPlugin(false, true)
  const path = '/src/sim/paymentPlan.ts'
  const loop = 'for (const key in w.lines) { if (!w.lines[key]) continue }\n'
  for (const n of [1, 2]) {
    const counts = scanCounts()
    const run = new Function('globalThis', 'w', plugin.transform(loop.repeat(n), path))
    run({ __benchScans: counts }, { lines: { a: true, b: false } })
    assert.equal(counts.paymentLines, 2 * n)
  }
  assert.throws(() => plugin.transform(loop.repeat(3), path), /特定/)
})

test('site diagnostics separate shared work, count one site per closing and follow tier changes', () => {
  let t = 0
  const p = closingProfile(() => t)
  const a = { id: 'a', population: 18000, economyTier: 'colony', kind: 'colony' }
  const b = { id: 'b', population: 100000, economyTier: 'city', kind: 'city' }
  const mine = { id: 'm', population: 0, unmanned: true }
  const area = [a, b]
  for (let i = 0; i < 2; i++) {
    p.mark('production')
    const record = (who, key, elapsed) => {
      p.sites.begin(who, key)
      t += elapsed
      p.sites.end()
    }
    record(a, 'employment', 2)
    record(b, 'finance', 1)
    record([mine], 'production', 3)
    record(area, 'firms', 5)
    record(a, 'finance', 1)
    t += 4
    for (const k of ['services','households','institutions','commerce','exports','accounts','finance','people','policy','end']) p.mark(k)
    a.population = 110000
    a.economyTier = 'city'
  }
  const closings = p.result(2)
  const { direct, shared, groups, measured, other } = closings.sites
  assert.equal(direct[0].months, 2)
  assert.equal(direct[0].total, 6)
  assert.equal(shared[0].firms, 10)
  assert.equal(groups.tier.mixed.total, 5)
  assert.equal(groups.tier['shared-city'].total, 5)
  assert.equal(groups.population.under20k.total, 3)
  assert.equal(groups.kind.mine.production, 6)
  assert.equal(measured, 24)
  assert.equal(other, 8)
  for (const g of Object.values(groups))
    assert.equal(Object.values(g).reduce((s, d) => s + d.total, 0), measured)
  const sample = { closings, wallUs: 40000 }
  assert.match(closingReport(0, 1, [sample, sample]), /無人鉱山 .*15.00%/)
  p.sites.begin(a, 'finance')
  assert.throws(() => p.sites.begin(a, 'finance'), /重複/)
  assert.throws(() => p.result(2), /不正/)
})

test('times investment lists once per investor after injecting visit counts', () => {
  let t = 0
  const p = closingProfile(() => t)
  const id = '/src/sim/companyGrowth.ts'
  const input = `
    const { suppliers, customers } = industryIndex(live)
    const candidates = opportunities(w, investors, customers)
  for (const site of sites) { tick(2) }
  for (const target of suppliers) { tick(3) }
  if (!winner) return
`
  const code = closingPlugin().transform(benchPlugin(false, true).transform(input, id), id)
  const scans = scanCounts()
  const run = new Function('globalThis', 'industryIndex', 'opportunities', 'tick', 'sites',
    'live', 'w', 'investors', 'winner', code)
  const tick = ms => { t += ms }
  const bench = { __benchClosing: p, __benchScans: scans }
  for (const sites of [[1, 2], []])
    run(bench, () => ({ suppliers: [1] }), () => tick(5), tick, sites)
  const closings = p.result(0)
  assert.deepEqual(closings.investments, {
    catalog: { calls: 2, ms: 10 }, sites: { calls: 2, ms: 4 }, suppliers: { calls: 2, ms: 6 },
  })
  assert.equal(scans.investorSites, 2)
  assert.equal(scans.investorSuppliers, 2)
  assert.throws(() => p.investment('suppliers'), /順序/)
  p.investment('sites')
  assert.throws(() => p.result(0), /未完了/)
  assert.throws(() => closingPlugin().transform(input + input, id), /境界/)
})

test('日次診断は複数国の処理を加算し、決算との重複や計測漏れを防ぐ', async () => {
  const { readFile } = await import('node:fs/promises')
  const path = '/src/sim/index.ts'
  const code = closingPlugin().transform(await readFile('.' + path, 'utf8'), path)
  assert.equal(code.match(/__benchClosing\?\.daily\(/g).length, 12)
  let time = 0
  const p = closingProfile(() => time++)
  for (const key of ['start', 'economy', 'voyages', 'closing', 'schedule',
    'research', 'sites', 'schedule', 'research', 'sites', 'schedule', 'end'])
    p.daily(key)
  const { daily } = p.result(0, 1)
  assert.deepEqual(daily.sites, { calls: 2, ms: 2 })
  assert.equal(Object.values(daily).reduce((sum, r) => sum + r.ms, 0), 11)
  assert.throws(() => p.result(0, 2), /日数/)
  assert.throws(() => p.daily('end'), /順序/)
  p.daily('start')
  assert.throws(() => p.result(0, 1), /日数/)
})
