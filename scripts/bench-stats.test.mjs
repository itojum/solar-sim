import { combinedReport, marketSummary, historyLabel, summary } from './bench-summary.mjs'
import { structure, footprintReport } from './bench-footprint.mjs'
import { compilationCosts, deoptCounts } from './deopt.mjs'
import { allocationRows, summarize } from './profile.mjs'
import { markets } from './market-stats.mjs'
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  intervalReport,
  closingStats,
  snapshot,
  statisticsRecord,
  statisticsReport,
  profileReport,
} from './bench-stats.mjs'

test('distinguishes grouped rights from physical shares and unavailable fields from zero', () => {
  const empty = structure({ bases: { a: {} } })
  const current = structure({
    bases: {
      a: {
        plots: { mine: { lots: [{ units: 7 }, { units: 3, stopped: true }] } },
      },
    },
    companies: { one: { closed: true } },
  })
  assert.deepEqual(current, {
    bases: 1,
    workshops: 1,
    shares: 2,
    units: 10,
    firms: 0,
  })
  const load = { peakClosingUs: 12345, peakRssKiB: 111, worldBytes: 222 }
  const report = footprintReport(
    168,
    { ...empty, ...load },
    { ...current, ...load },
  )
  assert.ok(report.includes('12.35 | 111 | 222 | 1 | — | — | — | —'))
  assert.ok(report.includes('1 | 1 | 2 | 10 | 0 |'))
})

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

test('excludes opening, duplicate and stale accounts and uses available periods only', () => {
  const world = {
    day: 9496.5,
    accountsDay: 9496.5,
    usdPerCr: 2,
    factions: { a: { accounts: { real: 10, exports: 4 } } },
    bases: { b: { businesses: { 工場: { arrears: 2 } } } },
  }
  const stats = closingStats(world.day)
  stats.observe(world)
  assert.equal(stats.recent(), null)
  assert.equal(stats.all(), null)
  world.day += 30
  world.accountsDay = world.day
  const before = structuredClone(world)
  stats.observe(world)
  stats.observe(world)
  assert.deepEqual(world, before)
  world.day++
  stats.observe(world)
  assert.deepEqual(stats.recent(), {
    startDay: 30,
    endDay: 30,
    count: 1,
    realGdp: 20,
    exports: 8,
    wageArrears: 4,
  })
  world.day += 29
  world.accountsDay = world.day
  world.bases.b.businesses.工場.arrears = 0
  stats.observe(world)
  assert.deepEqual(stats.all(), {
    startDay: 30,
    endDay: 60,
    count: 2,
    realGdp: 20,
    exports: 8,
    wageArrears: 2,
  })
  assert.deepEqual(stats.all(), stats.recent())
})

test('retains point values and averages a late wage spike without rounding each closing', () => {
  const stats = closingStats(0)
  const site = {
    bodyId: 'earth',
    population: 1,
    stock: { food: 1 },
    reserves: { food: 1 },
    businesses: { 工場: { arrears: 0 } },
  }
  const nation = { accounts: { real: 3e12, exports: 0 } }
  const world = {
    bases: {
      a: site,
      b: { ...site, unmanned: true },
      c: { ...site, status: 'abandoned' },
    },
    factions: { a: nation, b: { ...nation, mergedInto: 'a' } },
    chronicle: [],
  }
  let first
  for (let i = 1; i <= 13; i++) {
    world.accountsDay = world.day = 30 * i
    site.businesses.工場.arrears = i === 13 ? 12e12 : 0
    nation.accounts.exports = i === 1 ? 13e12 : 123456789.125
    stats.observe(world)
    if (i === 1) first = stats.recent()
  }
  const point = snapshot(world, 200)
  assert.equal(first.exports, 13e12)
  assert.equal(point.wageArrears, 12e12)
  point.recentMean = stats.recent()
  point.allMean = stats.all()
  assert.deepEqual(point.recentMean, {
    startDay: 60,
    endDay: 390,
    count: 12,
    realGdp: 3e12,
    exports: 123456789.125,
    wageArrears: 1e12,
  })
  assert.equal(point.allMean.exports, (13e12 + 12 * 123456789.125) / 13)
  assert.equal(point.allMean.wageArrears, 12e12 / 13)
  const report = statisticsReport(
    2026,
    [point],
    [{ ...point, recentMean: null }],
  )
  assert.match(report, /直近12決算 \| 60〜390 → — \| 12 → 0/)
  assert.match(report, /全決算期 \| 30〜390 \| 13 \| 3.000 \| 1.000 \| 0.923/)
})

test('keeps the costs and peak of a retired platform in the orbital comparison', () => {
  const w = {
    bases: {},
    chronicle: [],
    factions: {},
    usdPerCr: 2,
    orbitalDepots: {
      b: {
        retired: true,
        habitat: { people: 0, evacuated: 10 },
        colony: {
          peak: 10,
          expansions: 0,
          contractions: 1,
          propellant: 3,
          sales: 5,
          outlay: 7,
        },
      },
    },
  }
  const row = snapshot(w, 200)
  assert.equal(row.orbit.retired, 1)
  assert.equal(row.orbit.declined, 1)
  assert.equal(row.orbit.peakSum, 10)
  assert.equal(row.orbit.outlayCr, 14)
  assert.equal(row.population, 0)
})

test('counts each reported lunar or martian closing once and freezes samples', () => {
  const stats = closingStats(0)
  const recent = [[10, 4, 1, 2, 5, 6]]
  const bases = { b: { bodyId: 'moon', demography: { recent } } }
  const close = (day) =>
    stats.observe({ day, accountsDay: day, bases, factions: {} })
  close(30)
  const first = stats.flows()
  close(60)
  assert.deepEqual(stats.flows(), first)
  recent.push([...recent[0]])
  close(90)
  assert.equal(first.moon.births, 10)
  assert.deepEqual(stats.flows().moon, {
    births: 20,
    deaths: 8,
    war: 2,
    crisis: 4,
    incoming: 10,
    outgoing: 12,
  })
})

test('annualises the first and final twelve distinct price windows', () => {
  const w = {
    bases: { a: { accounts: { residents: 1, cpi: 100 } } },
    factions: { a: { accounts: { real: 1 } } },
  }
  const c = closingStats(0)
  for (let i = 1; i <= 24; i++) {
    w.day = w.accountsDay = i * 30
    if (i > 12) w.bases.a.accounts.cpi = 102
    c.observe(w)
    c.observe(w)
  }
  assert.equal(c.growth().real.rate, 0)
  assert.ok(
    Math.abs(c.growth().broad.rate - 100 * (1.02 ** (365.2425 / 360) - 1)) <
      1e-8,
  )
})

test('weights real value added by hours over the last twelve closings', () => {
  const tracker = markets((w) => w.rows)
  const w = { factions: {}, bodyAccounts: { earth: { gdp: 5, real: 4 } }, usdPerCr: 2 }
  for (let i = 0; i <= 12; i++) {
    w.rows = [{ name: '製造', real: i, hours: i === 12 ? 2 : 1 }]
    tracker.observe(w)
  }
  const result = tracker.snapshot(w)
  assert.deepEqual(result.opening, { gdp: 10, real: 8 })
  assert.equal(result.sectors[0].perHour, 6)
  assert.equal(markets().snapshot(w).sectors, undefined)
})

test('counts a loan only once across closings', () => {
  const tracker = markets()
  const w = { factions: { a: { bank: { book: [{ operator: {} }] } } } }
  tracker.observe(w)
  tracker.observe(w)
  assert.equal(tracker.snapshot(w).localLoans, 1)
})

test('pairs profile entries by source path and distinguishes missing from zero', () => {
  const report = profileReport(
    2026,
    {
      phases: [{ name: 'commerce', pct: 12 }],
      branches: [],
      functions: [{ name: 'trade bench/base/src/sim/ground.ts', pct: 3.3 }],
    },
    {
      phases: [],
      branches: [],
      functions: [
        { name: 'trade bench/head/src/sim/ground.ts', pct: 2 },
        { name: 'trade bench/head/src/sim/other.ts', pct: 0 },
      ],
    },
  )
  assert.ok(report.includes('| trade src/sim/ground.ts | 3.3% | 2% |'))
  assert.ok(report.includes('| trade src/sim/other.ts | — | 0% |'))
  assert.ok(report.includes('| commerce | 12% | — |'))
})

test('monthly calls include nested work once and exclude garbage collection', () => {
  const names = [
    'simulate',
    'step',
    'productionMonth',
    'produce',
    'recruit',
    'prepareServices',
    '(garbage collector)',
  ]
  const nodes = names.map((functionName, id) => ({
    id,
    callFrame: { functionName, url: 'sim.mjs' },
    children: id < names.length - 1 ? [id + 1] : [],
  }))
  const result = summarize(
    { nodes, samples: [3, 4, 5, 6], timeDeltas: [10000, 20000, 40000, 30000] },
    { findEntry: () => ({ originalSource: '../bench/base/src/sim/labor.ts' }) },
  )
  assert.deepEqual(result.details, [
    {
      name: 'recruit → prepareServices bench/base/src/sim/labor.ts',
      seconds: 0.04,
      pct: 40,
    },
  ])
  assert.ok(profileReport(0, result, result).includes(
    '| recruit → prepareServices src/sim/labor.ts | 40% | 40% |',
  ))
  assert.deepEqual(result.branches, [
    {
      name: 'produce → recruit bench/base/src/sim/labor.ts',
      seconds: 0.06,
      pct: 60,
    },
  ])
  assert.ok(
    profileReport(0, result, result).includes(
      '| produce → recruit src/sim/labor.ts | 60% | 60% |',
    ),
  )
})

test('allocation samples count each byte at the nearest simulation frame', () => {
  const frame = (functionName, selfSize, children = [], url = 'sim.mjs') => ({
    callFrame: { functionName, url }, selfSize, children,
  })
  const rows = allocationRows(
    frame('root', 500, [
      frame('trade', 10, [frame('push', 20, [], ''), frame('sale', 60)]),
      frame('trade', 10),
    ], ''),
    { findEntry: () => ({ originalSource: '../bench/base/src/sim/ground.ts' }) },
  )
  assert.deepEqual(rows, [
    { name: 'sale bench/base/src/sim/ground.ts', pct: 60 },
    { name: 'trade bench/base/src/sim/ground.ts', pct: 40 },
  ])
})

test('labels the late CPU profile separately from opening allocation samples', () => {
  const cpu = { phases: [], branches: [], functions: [] }
  const late = profileReport(1, cpu, cpu)
  assert.match(late, /200年の計測後/)
  assert.doesNotMatch(late, /ヒープ/)
  const early = { ...cpu, allocations: [{ name: 'trade', pct: 5 }] }
  const report = profileReport(1, early, early)
  const end = { ...early, lateHeapDays: 360 }
  const diagnostic = profileReport(1, end, end)
  assert.match(diagnostic, /200年の計測後.*続く360日でヒープ/)
  assert.ok(diagnostic.includes('| trade | 5% | 5% |'))
  assert.match(report, /ヒープ/)
  assert.ok(report.includes('| trade | 5% | 5% |'))
})

test('reports market and closing samples separately inside the monthly journal', () => {
  const frame = (id, functionName, children = []) => ({
    id, callFrame: { functionName, url: 'sim.mjs' }, children,
  })
  const nodes = [
    frame(0, 'simulate', [1]), frame(1, 'step', [2]),
    frame(2, 'closeMonth', [11]), frame(11, 'withLoanIndex', [12]),
    frame(12, 'settleMonth', [3]), frame(3, 'postMonthlySales', [4]),
    frame(4, '', [5, 9, 10]), frame(5, 'withTariffBook', [6]),
    frame(6, '', [7, 8]), frame(7, 'commerce'), frame(8, 'surveyExports'),
    frame(9, 'updateBilateralTrade'), frame(10, 'closeAccounts'),
  ]
  const result = summarize(
    { nodes, samples: [7, 8, 9, 10], timeDeltas: [40000, 10000, 20000, 30000] },
    { findEntry: () => ({ originalSource: 'src/sim/index.ts' }) },
  )
  assert.deepEqual(result.phases.map(({ name, pct }) => [name, pct]), [
    ['commerce', 40], ['closeAccounts', 30],
    ['updateBilateralTrade', 20], ['surveyExports', 10],
  ])
})

test('separates warm-up invalidations from replay bailouts', () => {
  const log = [
    '[marking dependent code ABC, reason: dependent prototype chain changed]',
    '[marking dependent code DEF, reason: dependent field type changed]',
    '[generalizing]maturity:s{Any;mutable}->d{Any;mutable} (+6 maps) [~open+5 at file:///tmp/sim.mjs:12]',
    'END_REPLAY',
    '[bailout (kind: deopt-eager, reason: wrong map)]',
    '[bailout (kind: deopt-eager): begin. deoptimizing 0x123 <JSFunction splitLot (sfi = 0x123)>]',
    'END_REPLAY',
    '[bailout during shutdown]',
  ].join('\r\n')
  assert.deepEqual(deoptCounts(log, 2), [
    { invalidated: 2, bailouts: 0, wrongMap: 0, functions: new Map(), fields: new Map([['maturity', 2]]) },
    { invalidated: 0, bailouts: 2, wrongMap: 1, functions: new Map([['splitLot', 1]]), fields: new Map() },
  ])
  assert.deepEqual(deoptCounts(log.replace('END_REPLAY', '[trace]END_REPLAY'), 2), deoptCounts(log, 2))
  assert.throws(() => deoptCounts(log, 3))
})

test('layout comparison retains ledger order, nested dictionaries, arrays and values', async () => {
  const { orderedLayout } = await import('./bench-layout.mjs')
  const digest = (w) => JSON.stringify(orderedLayout(w))
  const contract = { quantity: 1, suppliers: { x: 3, y: 2 } }
  const a = {
    factions: {},
    bases: { a: { enterpriseStock: { value: [1, 2], shipped: [0] } }, b: {} },
    agreements: { first: contract, second: {} },
  }
  const b = structuredClone(a)
  b.agreements.first = { suppliers: contract.suppliers, quantity: 1 }
  b.bases.a.enterpriseStock = { shipped: [0], value: [1, 2] }
  assert.equal(digest(a), digest(b))
  for (const change of [
    { agreements: { second: {}, first: contract } },
    { bases: { b: {}, a: a.bases.a } },
    { agreements: { first: { ...contract, suppliers: { y: 2, x: 3 } }, second: {} } },
    { agreements: { first: { ...contract, quantity: 2 }, second: {} } },
  ]) assert.notEqual(digest(a), digest({ ...b, ...change }))
  b.bases.a.enterpriseStock.value.reverse()
  assert.notEqual(digest(a), digest(b))
})

test('fixed education and household slots preserve group and asset order', async () => {
  const { orderedLayout } = await import('./bench-layout.mjs')
  const digest = (w) => JSON.stringify(orderedLayout(w))
  const group = { savings: 1, fundUnits: { a: 3, b: 2 } }
  const site = {
    academy: { active: true, retraining: 1 },
    households: { groups: [group, { savings: 2 }], mortgage: 3 },
  }
  const a = { factions: {}, bases: { a: site }, day: 1 }
  const b = { day: 1, bases: { a: structuredClone(site) }, factions: {} }
  b.bases.a.academy = { retraining: 1, active: true }
  const groups = b.bases.a.households.groups
  groups[0] = { fundUnits: { a: 3, b: 2 }, savings: 1 }
  assert.equal(digest(a), digest(b))
  groups.reverse()
  assert.notEqual(digest(a), digest(b))
  groups.reverse()
  groups[0].fundUnits = { b: 2, a: 3 }
  assert.notEqual(digest(a), digest(b))
})

test('compiler times include all phases and repeated TurboFan jobs only', () => {
  const line = '[completed compiling 0x1 <JSFunction trade (sfi = 0x2)> (target TURBOFAN_JS) - took 0.250, 3.000, 0.500 ms]'
  const log = [line, line.replace('TURBOFAN_JS', 'MAGLEV'), line, 'END_REPLAY']
  assert.deepEqual(compilationCosts(log.join('\n')), new Map([
    ['trade', { count: 2, ms: 7.5 }],
  ]))
})

test('workshop layout keeps the order of activities, owners and their accounts', async () => {
  const { orderedLayout } = await import('./bench-layout.mjs')
  const digest = (plots) =>
    JSON.stringify(orderedLayout({ bases: { a: { plots } }, factions: {} }))
  const accounts = { x: {}, y: {} }
  const lots = [{ owner: 'x', units: 4 }, { owner: 'y', units: 6 }]
  const first = { lots, accounts }
  const second = { lots: [] }
  const value = digest({ first, second })
  assert.equal(value, digest({
    first: { accounts, lots: [{ units: 4, owner: 'x' }, lots[1]] }, second,
  }))
  assert.notEqual(value, digest({ second, first }))
  assert.notEqual(value, digest({ first: { accounts, lots: [...lots].reverse() }, second }))
  assert.notEqual(value, digest({ first: { accounts: { y: {}, x: {} }, lots }, second }))
})

test('profile groups mapped line ticks and excludes missing lines', () => {
  const nodes = [{
    id: 1,
    callFrame: { functionName: 'simulate', url: 'sim.mjs' },
    positionTicks: [{ line: 2, ticks: 3 }, { line: 3, ticks: 1 }, { line: 4, ticks: 5 }],
  }]
  const result = summarize(
    { nodes, samples: [1], timeDeltas: [2000] },
    { findEntry: (line) => ({
      generatedLine: Math.min(2, line), originalSource: '../src/a.ts', originalLine: 5,
    }) },
  )
  assert.deepEqual(result.lines, [['simulate src/a.ts:6', 4]])
  assert.ok(profileReport(0, result, result).includes('| simulate src/a.ts:6 | 4 |'))
})

test('CPU period differences use the change since the preceding observation', () => {
  const world = { bases: {}, chronicle: [], factions: {} }
  const row = (year, seconds) => ({ ...snapshot(world, year), cpuUs: seconds * 1e6 })
  const report = statisticsReport(0,
    [row(20, 10), row(40, 30)],
    [row(20, 11), row(40, 26)],
  )
  assert.ok(report.includes('| 20 | 10.00 | 11.00 | 10.00% | 10.00% |'))
  assert.ok(report.includes('| 40 | 30.00 | 26.00 | -13.33% | -25.00% |'))
})

test('exports paired headline microseconds independently of annual samples', () => {
  const base = [{ year: 200, cpuUs: 199999999 }]
  const head = [{ year: 200, cpuUs: 189999999 }]
  const pairs = [
    [
      { samples: base, cpuUs: 200000001, hash: 'a', layoutHash: 'c' },
      { samples: head, cpuUs: 190000002, hash: 'b', layoutHash: 'c' },
    ],
    [
      { samples: [], cpuUs: 200000003, hash: 'a', layoutHash: 'c' },
      { samples: [], cpuUs: 190000001, hash: 'a', layoutHash: 'c' },
    ],
  ]
  assert.deepEqual(statisticsRecord({ seed: 0, pairs }, 73050), {
    seed: 0,
    history: '項目順のみ',
    base,
    head,
    timing: {
      days: 73050,
      rounds: [
        { baseUs: 200000001, headUs: 190000002 },
        { baseUs: 200000003, headUs: 190000001 },
      ],
    },
  })
})

import { industryStats } from './industry-stats.mjs'

test('counts sustained production failures once and resets after abandonment', () => {
  const stats = industryStats()
  const p = { item: 0, lots: [{ owner: '' }, { owner: 'a' }, { owner: 'b' }] }
  const b = { plots: { farm: p }, plant: { made: [0], stock: [0], target: [1] } }
  const w = { day: 0, bases: { b } }
  function close(n, made) {
    while (n--) {
      p.last = w.day += 30
      b.plant.made[0] = made
      stats.observe(w)
    }
  }
  close(3, 1)
  close(5, 0)
  assert.equal(stats.snapshot().events, 0)
  close(3, 0)
  close(3, 1)
  assert.deepEqual(stats.snapshot(), { events: 1, recovered: 1, scarce: 1,
    exposure: 6, idle: 3, facilities: 1, multiple: 1, mixed: 0 })
  b.status = 'abandoned'
  close(1, 0)
  b.status = 'stable'
  close(8, 0)
  assert.equal(stats.snapshot().events, 1)
})

import { employmentStats } from './employment-stats.mjs'
test('measures hiring after transfers, local and global concentration, and right censoring', () => {
  const lots = [
    { owner: '', units: 1, employer: { workers: 10 } },
    { owner: 'a', units: 8, employer: { workers: 80 } },
    { owner: 'b', units: 1, employer: { workers: 10 } },
  ]
  const w = { day: 10, bases: { home: {
    plots: { mill: { item: 2, lots } }, businesses: { mill: { workers: 100 } }
  } }, companies: { a: { founded: 10 }, b: { founded: 40 } } }
  let hires
  const m = employmentStats(w, (_, fn) => { hires = fn })
  w.day = 70
  hires(lots,[1,7,2])
  m.observe()
  const first = m.snapshot()
  assert.equal(first.entrantWins,2)
  assert.equal(first.contested,10)
  assert.equal(first.entrantExpected,1)
  assert.equal(first.sharedHhi,0.66)
  assert.equal(first.multiTop,0.8)
  assert.equal(first.top,80/90)
  assert.equal(first.eligible,0)
  m.observe()
  assert.equal(m.snapshot().longestDominance,2)
  lots[1].employer.workers = 5
  lots[2].employer.workers = 85
  w.day += 1900
  m.observe()
  assert.equal(m.snapshot().survived,1)
  assert.equal(m.snapshot().leaderChanges,1)
  assert.equal(first.periods,1)
  assert.equal(employmentStats(w).snapshot().additions,null)
})

test('counts top five retention over exactly 240 closes with ten employers', () => {
  const lots = Array.from({length: 10}, (_, i) =>
    ({owner: String(i), units: 1, employer: {workers: i + 1}}))
  const m = employmentStats({day: 0, bases: {b: {
    plots: {a: {item: 1, lots}}, businesses: {a: {workers: 55}}
  }}})
  for (let i = 0; i < 240; i++) m.observe()
  assert.equal(m.snapshot().ranked, 0)
  lots[0].employer.workers = 12
  m.observe()
  assert.equal(m.snapshot().retained, 4)
  assert.equal(m.snapshot().ranked, 5)
  lots.pop()
  m.observe()
  assert.equal(m.snapshot().ranked, 5)
})

test('uses incremental CPU per day and interval-end counts for slowdown', () => {
  const point = (year, cpuUs) => ({ year, cpuUs, scale: { bases: 4, firms: 3, ships: 2 } })
  const report = intervalReport([
    [point(20, 7305000), point(20, 7305000)],
    [point(40, 21915000), point(40, 10957500)],
  ])
  assert.ok(report.includes('| 40 | 2.0000 | 0.5000 | 4/3/2 | 4/3/2 |'))
  assert.ok(report.includes('2.000 → 0.500'))
})

test('200年の一覧は指定順を保ち、秒数を丸める前の比の幾何平均を出す', () => {
  const a = { hash: 'a', layoutHash: 'x' }
  const b = { hash: 'b', layoutHash: 'y' }
  const result = (seed, base, head, report) => ({
    seed,
    stats: statisticsRecord({ seed, pairs: [[base, head]] }, 73050),
    report,
  })
  const results = [
    result(2026, { ...a, cpuUs: 2000000 }, { ...a, cpuUs: 1000000 }, '先の詳細'),
    result(0, { ...a, cpuUs: 3000000 }, { ...b, cpuUs: 6000000 }, '次の詳細'),
  ]
  const text = summary(results)
  assert.match(text, /^### 200年の計算時間　\+0\.0%/)
  assert.ok(text.includes('| 2026 | 2.000000 | 1.000000 | **−50.0%** | 同じ |\n| 0 | 3.000000 | 6.000000 | **+100.0%** | 変化 |'))
  assert.doesNotMatch(text, /先の詳細|次の詳細/)
  assert.equal(combinedReport(results), text + '\n\n## シード 2026\n\n先の詳細\n\n## シード 0\n\n次の詳細')
  assert.equal(historyLabel([[a, a], [a, b]]), '変化')
})

test('200年の一部欠落を明示し、1 MiBを超える詳細も1ファイルに全文を残す', () => {
  const result = {
    seed: 1,
    stats: { timing: { rounds: [{ baseUs: 10, headUs: 9 }] }, history: '同じ' },
    report: '計測結果',
  }
  const partial = summary([result, { seed: 3 }])
  assert.match(partial, /集計未完了（1\/2件）/)
  assert.match(partial, /\| 3 .*結果なし/)
  const report = 'あ'.repeat(400000) + '\n最後の行\n'
  const results = [{ ...result, report }, { seed: 3 }, { ...result, seed: 0 }]
  assert.equal(
    combinedReport(results),
    summary(results) + '\n\n## シード 1\n\n' + report + '\n\n## シード 0\n\n計測結果',
  )
  assert.ok(Buffer.byteLength(summary(results)) < 1024 * 1024)
})

test('市場再生の中央値と年代差を取り、欠測時は全体比を表示しない',()=>{
 const row=(day,cpu)=>({day,trade:{calls:5,arrivals:6,dispatches:8,inputBytes:1500000},rounds:[1,40,2,3].map(v=>({trade:{bytes:1500000,cpuUs:v*cpu,inputUs:200,wasmUs:400}}))})
 const sample=(seed,cpu)=>({seed,stats:{id:'b45',results:[row(20,1000),row(200,cpu)]}})
 const output=marketSummary([sample(0,2000),sample(1,500)])
 assert.match(output,/1\.50 .* 2\.50 /)
 assert.match(output,/\+100\.0%/)
 assert.match(output,/年代差　\+0\.0%/)
 assert.match(marketSummary([sample(0,2000),{seed:1}]),/集計未完了（1\/2件）/)
 assert.throws(()=>marketSummary([sample(0,NaN)]))
})

test('SoA statistics observe the timed run without replaying or resetting it', async () => {
  const { measureMonthly } = await import('./monthly-bench.mjs')
  const shop = { state: undefined }
  const world = { day: 0, factions: {}, bases: { b: { population: 1, businesses: { x: shop } } } }
  const events = []
  class Monthly {
    advance(slot, run) {
      assert.equal(slot, world.day % 30)
      run()
    }
  }
  const sim = {
    Monthly,
    businessState(x) {
      assert.equal(x, shop)
      return world.day === 30 ? '閉鎖' : '稼働'
    },
    regionalBooks: {
      ledger: { table: { page: { buffer: new ArrayBuffer(8) } } },
      prior: { packet: { branches: 2 } },
      current: { packet: { branches: 2 } },
      branchesReused: 2,
      reused: 9, // A legacy build also included seven factory rows.
    },
    step(w) {
      if (++w.day % 30 === 0) w.accountsDay = w.day
    },
  }
  const observe = {
    next: 30,
    closing() { events.push(['closing', world.day]) },
    sample() {
      events.push(['sample', world.day])
      this.next += 29
    },
  }
  let continuation
  const result = await measureMonthly(sim, '', world, 61, 'sync', observe,
    controller => { continuation = controller })
  assert.equal(world.day, 61)
  assert.ok(continuation instanceof Monthly)
  assert.equal(result.economy.length, 2)
  assert.deepEqual(result.economy.map(row => row.closed), [1, 0])
  assert.equal(result.reused, 4)
  assert.equal(result.ready, 2)
  assert.equal(result.sent, 0)
  assert.deepEqual(events, [['closing', 30], ['sample', 30], ['sample', 59], ['closing', 60]])
})

test('rotates every seed through every position and balances the two sides', async () => {
  const { schedule } = await import('./bench-conditions.mjs')
  const rows = [2026, 0, 1, 3].map(seed => ({ seed }))
  const runs = rows.map((_, i) => schedule(rows, i))
  for (const [i, row] of rows.entries()) {
    assert.equal(runs[i][0].row, row)
    assert.equal(new Set(runs.map(run => run[i].row)).size, 4)
    const orders = runs.map(run => run.find(entry => entry.row === row).sides)
    assert.equal(orders.filter(([first]) => first === 0).length, 2)
    for (const [first, second] of orders) assert.equal(first + second, 1)
  }
  assert.deepEqual(rows.map(row => row.seed), [2026, 0, 1, 3])
})

test('checks shared monthly pages and rejects mixed or missing buffers', async () => {
  const { checkPacket, conditions } = await import('./bench-conditions.mjs')
  assert.deepEqual(conditions('memory'), ['copy', 'shared'])
  assert.deepEqual(conditions('worker-copy'), ['copy', 'copy'])
  for (const mode of ['worker', 'parallel', 'sync'])
    assert.deepEqual(conditions(mode), ['shared', 'shared'])
  assert.throws(() => conditions('other'))
  for (const shared of [false, true]) {
    const make = () => new Uint8Array(shared ? new SharedArrayBuffer(8) : new ArrayBuffer(8))
    const input = { facts: make(), ids: make(), skills: { values: make(), levels: make() } }
    const page = { input, statements: make() }
    checkPacket(structuredClone(page), shared)
    assert.throws(() => checkPacket(page, !shared))
    for (const field of [input, input.skills, page]) {
      for (const key of Object.keys(field)) {
        const old = field[key]
        if (!old.buffer) continue
        field[key] = new Uint8Array(shared ? new ArrayBuffer(8) : new SharedArrayBuffer(8))
        assert.throws(() => checkPacket(page, shared))
        field[key] = old
      }
    }
    delete input.skills
    checkPacket(page, shared)
    delete input.ids
    assert.throws(() => checkPacket(page, shared))
  }
})

test('separates acquired companies from liquidations without losing late mergers or counting young firms as survivors', () => {
  const world = { day: 100, companies: {} }
  const m = employmentStats(world)
  const entry = { home: 'a', specialty: 'steel', founded: 101 }
  world.companies = {
    existing: { ...entry, founded: 100 },
    peer: { ...entry },
    early: { ...entry, closed: 1927, successor: 'peer' },
    late: { ...entry, closed: 1928, successor: 'peer' },
    exit: { ...entry, home: 'b', closed: 400 },
    young: { ...entry, specialty: 'fuel', founded: 1999, closed: 2000, successor: 'peer', parentCompany: 'peer' },
  }
  world.day = 2000
  const row = m.snapshot()
  assert.deepEqual([row.founded, row.uniqueEntries, row.divisions], [5, 3, 1])
  assert.deepEqual([row.active, row.merged, row.liquidated], [1, 3, 1])
  assert.deepEqual([row.eligible, row.survived, row.mergedByFive, row.liquidatedByFive], [4, 2, 1, 1])
  assert.deepEqual(m.snapshot(), row)
})
