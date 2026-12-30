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

test('includes aging and fused bilateral postings once in the trade phase', () => {
  const nodes = ['simulate', 'step', 'closeMonth', 'postMonthlySales',
    'openBilateralTrade', 'closeAccounts', 'bookMargins', 'postTrade'].map(
    (functionName, id) => ({
      id, callFrame: { functionName, url: 'sim.mjs' },
      children: id === 3 ? [4, 5] : id === 4 || id === 7 ? [] : [id + 1],
    }),
  )
  const result = summarize(
    { nodes, samples: [4, 6, 7], timeDeltas: [10000, 60000, 30000] },
    { findEntry: () => ({ originalSource: 'src/sim/sovereignty.ts' }) },
  )
  assert.deepEqual(result.phases.map(({ name, pct }) => [name, pct]), [
    ['closeAccounts', 60], ['updateBilateralTrade', 40],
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

test('fixed ship and loan fields retain launch, payment and ownership order', async () => {
  const { orderedLayout } = await import('./bench-layout.mjs')
  const digest = (ships, book) =>
    JSON.stringify(orderedLayout({ bases: {}, ships, factions: { f: { bank: { book } } } }))
  const ship = { passengers: 3, targetId: 'b0' }
  const parts = { b1: 2, b2: 3 }
  const loan = { balance: 5, participants: parts }
  const ships = { s0: ship, s1: {} }, book = [loan, {}]
  const base = digest(ships, book)
  assert.equal(base, digest(
    { s0: { targetId: 'b0', passengers: 3 }, s1: {} },
    [{ participants: parts, balance: 5 }, {}],
  ))
  assert.notEqual(base, digest({ s1: {}, s0: ship }, book))
  assert.notEqual(base, digest(ships, [{}, loan]))
  assert.notEqual(base, digest({ s0: { ...ship, passengers: 4 }, s1: {} }, book))
  assert.notEqual(base, digest(ships, [{ ...loan, balance: 6 }, {}]))
  assert.notEqual(base, digest(ships, [{ ...loan, participants: { b2: 3, b1: 2 } }, {}]))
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

test('50年は長期統計のない実測値をまとめ、200年の記録が混ざった場合は拒否する', () => {
  const side = { samples: [], hash: 'same', layoutHash: 'same' }
  const stats = statisticsRecord({
    seed: 0,
    pairs: [[{ ...side, cpuUs: 2500000 }, { ...side, cpuUs: 2000000 }]],
  }, 18263)
  const rows = [{ seed: 0, stats, report: '月次608回' }]
  assert.match(summary(rows, 50), /^### 50年の計算時間　−20\.0%/)
  assert.match(combinedReport(rows, 50), /50年の計算時間[\s\S]*月次608回/)
  assert.match(summary([...rows, { seed: 1 }], 50), /集計未完了（1\/2件）/)
  assert.throws(() => summary(rows, 200), /計測日数/)
  stats.timing.days = 73050
  assert.throws(() => summary(rows, 50), /計測日数/)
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

test('separates monthly Wasm preparation, call and settlement including child frames', () => {
  const frame = (id, functionName, children = [], url = 'sim.mjs') =>
    ({ id, callFrame: { functionName, url }, children })
  const nodes = [
    frame(0, 'simulate', [1]), frame(1, 'step', [2]),
    frame(2, 'closeMonth', [3, 12]), frame(3, 'productionMonth', [4]),
    frame(4, 'produce', [5, 8, 10, 15]), frame(5, 'manufacture', [6, 7, 14]),
    frame(6, 'prepareDemand'), frame(7, 'prepareProduction'),
    frame(8, 'run', [9]), frame(9, 'wasm-function[12]', [], 'wasm://module'),
    frame(10, 'finishProduction', [11, 13]), frame(11, '(garbage collector)'),
    frame(12, 'run'), frame(13, 'learnLocalProduction'),
    frame(14, 'prepareMonthlyBatch'), frame(15, 'distributeProduction', [16]), frame(16, 'postSites'),
  ]
  const result = summarize(
    {
      nodes, samples: [6, 7, 8, 9, 10, 11, 12, 13, 14, 16],
      timeDeltas: [5000, 11000, 2000, 8000, 5000, 10000, 30000, 22000, 4000, 3000],
    },
    { findEntry: () => ({ originalSource: 'bench/head/src/wasm/engine.ts' }) },
  )
  assert.deepEqual(result.closingMs, {
    total: 100, closing: 90, production: 60, stages: 60, run: 10,
  })
  assert.deepEqual(result.monthlyWasm.map(({ name, pct }) => [name, pct]), [
    ['生産結果の反映・習熟・決済', 30],
    ['入力の準備', 20],
    ['Wasm呼び出しと実行', 10],
  ])
  const ts = { phases: [], branches: [], functions: [] }
  const report = profileReport(0, ts, result)
  assert.ok(report.includes('| 月次生産のWasm関連3区間 | 60.00% | 66.67% | 100.00% |'))
  assert.ok(report.includes('| うち呼び出しと実行 | 10.00% | 11.11% | 16.67% |'))
  assert.ok(profileReport(0, ts, result).includes('| Wasm呼び出しと実行 | — | 10% |'))
  assert.ok(!profileReport(0, ts, ts).includes('月次生産のWasm関連処理'))
})

test('日次の比較は当番国の計画と決算を除き、月次の受注・習熟・決済は入出力と分ける', async () => {
  const { handoffMonth, handoffReport } = await import('./bench-handoff.mjs')
  const costs = {
    shift: 9, plan: 11, close: 60, setup: 0.5, orders: 8, input: 1,
    run: 0.75, output: 2, prices: 0.25, learn: 2, settle: 1, blocks: 0,
  }
  const ts = handoffMonth(costs, 100, false)
  assert.deepEqual(ts, {
    day: 29, shift: 9, plan: 11, close: 60, orders: 8, input: 1.5, run: 0.75,
    output: 2.25, settle: 3, exchange: 3.75,
  })
  const mixed = { ...costs, blocks: 30, pack: 3, compute: 2, shift: 12 }
  const wasm = handoffMonth(mixed, 103, true)
  assert.deepEqual(wasm, {
    day: 32, shift: 12, plan: 11, blocks: 30, pack: 3, compute: 2, apply: 7, exchange: 10,
  })
  assert.throws(() => handoffMonth(costs, 100, true))
  assert.throws(() => handoffMonth(mixed, 100, false))
  const report = handoffReport(0, { warmup: 2, ts: [ts, ts], wasm: [wasm, { ...wasm, exchange: 11 }], same: 0, rng: 2 })
  assert.ok(report.includes('日次の入出力合計 | — | 10.500'))
  assert.ok(report.includes('月次生産の入出力合計 | 3.750 | —'))
  assert.ok(report.includes('0/2期、乱数状態は2/2期'))
  assert.ok(!report.includes('延べ件数'))
  const sites = { total: 5, upkeep: 5, housing: 2, localHomes: 1, cities: 1, grids: 3, development: 1, retired: 0,
    recycling: 0, active: 2, academy: 1 }
  const measured = handoffReport(0, { warmup: 2, ts: [{ ...ts, sites }, { ...ts, sites }],
    wasm: [wasm, wasm], same: 2, rng: 2 })
  assert.ok(measured.includes('住宅と建材の一括精算 | 4 | 10'))
  assert.ok(measured.includes('電力網と開発 | 2 | 6'))
  assert.ok(measured.includes('退役品の回収 | 0 | 0'))
  assert.ok(!measured.includes('最初に不一致'))
  const rejected = { reserves: 1, grants: 2, sales: 1, inventory: 0, profit: 0, advances: 0 }
  const diagnostics = attempts => handoffReport(0, { warmup: 2, ts: [{ ...ts,
    sites: { ...sites, rejected, factoryAttempts: attempts, factoryPosts: 3 } }],
    wasm: [wasm], same: 1, rng: 1 })
  assert.ok(diagnostics(8).includes('| 補助金 | 2 |'))
  assert.ok(diagnostics(8).includes('| 対象外・その他 | 1 |'))
  assert.throws(() => diagnostics(6), /工場の不採用件数/)
})

test('日次の受け渡しと同じ拠点処理を比べ、未完了のシードは倍率に入れない', () => {
  const side = (seed, duration) => ({ seed, stats: {
    timing: { rounds: [{ baseUs: 1000, headUs: 800 }] }, history: '同じ',
    handoff: {
      ts: [{ day: 20, shift: duration, exchange: 1 }, { day: 26, shift: duration, exchange: 2 }],
      wasm: [{ shift: 11, exchange: 10 }, { shift: 5, exchange: 2 }],
    },
  } })
  const a = side(1, 2), b = side(3, 8)
  const report = summary([a, b])
  assert.ok(report.includes('| 1 | 23.000 | 1.500 | 2.000 | 6.000 | 8.000 | 1/2 |'))
  assert.ok(report.includes('入出力だけで1.50倍、計算込みで2.00倍'))
  assert.ok(summary([a, { seed: 0 }]).includes('日次比較の集計未完了'))
  a.stats.handoff.ts.pop()
  assert.throws(() => summary([a]), /期数/)
})

test('日次比較専用のビルドで切替と入出力の計測位置を照合する', async () => {
  const { readFileSync } = await import('node:fs')
  const { dailySwitch, handoffProbe } = await import('./bench-handoff.mjs')
  for (const plugin of [dailySwitch(), handoffProbe()]) {
    for (const file of ['sim/index', 'sim/accounts', 'sim/factoryAccounts', 'sim/products', 'sim/regionalProduction', 'wasm/utilities', 'wasm/bench']) {
      const url = new URL('../src/' + file + '.ts', import.meta.url)
      const output = plugin.transform(readFileSync(url, 'utf8'), url.pathname)
      if (file === 'sim/factoryAccounts' && plugin.name === 'bench-handoff')
        assert.equal(output.match(/__times.sites.rejected/g)?.length, 6)
      if (file === 'sim/accounts' && plugin.name === 'bench-handoff') {
        assert.equal(output.match(/__times\.output/g)?.length, 11)
        assert.match(output, /checked\.invoices \+= sites\.length/)
        assert.match(output, /checked\.factoryPosts\+\+/)
        assert.match(output, /const __setup = performance.now\(\);\s+const environment/)
        assert.ok(!output.includes('const result = develop('))
      }
      if (file === 'sim/regionalProduction' && plugin.name === 'bench-handoff')
        assert.match(output, /postSites\(d, allocation\)\s*globalThis\.__times\.output/)
      if (file === 'sim/index') {
        assert.ok(output.includes('performance.now()') === (plugin.name === 'bench-handoff'))
        assert.ok(!output.includes('const utilities = dailyBatch(wasm?.world)'))
      }
    }
    plugin.buildEnd()
  }
})

test('日次TSの切り替えを挟んでも拠点の集計範囲と月次の内訳が変わらない', () => {
  const frame = (id, functionName, children = []) => ({
    id, callFrame: { functionName, url: 'sim.mjs' }, children,
  })
  const nodes = [
    frame(0, 'simulate', [1]), frame(1, 'step', [2]),
    frame(2, 'withDailyTS', [3]), frame(3, 'advance', [4, 5]),
    frame(4, 'economy'), frame(5, 'finishDay', [6]),
    frame(6, 'closeMonth', [7]), frame(7, 'withMonthlyEngine', [8]),
    frame(8, 'settleMonth', [9]), frame(9, 'productionMonth', [10]),
    frame(10, 'advance', [11]), frame(11, 'facility'),
  ]
  const result = summarize(
    { nodes, samples: [3, 4, 11], timeDeltas: [10000, 30000, 60000] },
    { findEntry: () => ({ originalSource: 'src/sim/index.ts' }) },
  )
  assert.deepEqual(result.phases.map(({ name, pct }) => [name, pct]), [
    ['productionMonth', 60], ['economy', 30], ['step自身', 10],
  ])
  assert.equal(result.closingMs.closing, 60)
})

test('月次1回の平均は期数で重み付けし、割合は区間の総時間で求める', async () => {
  const { monthlyAverages, monthlyAverageReport } = await import('./bench-average.mjs')
  const x = { orders: 1, input: 1, run: 1, output: 1, settle: 2, close: 10 }
  const y = { ...x, input: 4, run: 2, close: 40 }
  assert.deepEqual(monthlyAverages([x, x, y]), {
    orders: 1, input: 2, run: 4 / 3, output: 1, settle: 2, close: 20, exchange: 3, batch: 13 / 3,
    other: 38 / 3,
  })
  const table = monthlyAverageReport([x, x, y]).join('\n')
  assert.ok(table.includes('Wasm呼び出しと計算 | 1.333 | 6.67% | 30.77%'))
  assert.ok(table.includes('入出力小計（入力準備＋書き戻し） | 3.000 | 15.00% | 69.23%'))
  assert.ok(table.includes('Wasm関連合計（入出力＋呼び出しと計算） | 4.333 | 21.67% | 100.00%'))
  assert.throws(() => monthlyAverages([{ ...x, close: 3 }]), /範囲外/)
  assert.throws(() => monthlyAverages([{ ...x, input: NaN }]), /不正/)
  const result = (seed, rows) => ({ seed, stats: {
    timing: { rounds: [{ baseUs: 1000, headUs: 800 }] }, history: '同じ',
    handoff: {
      ts: rows.map(r => ({ ...r, day: 30, shift: 4, exchange: r.input + r.output })),
      wasm: rows.map(() => ({ shift: 4, exchange: 1 })),
    },
  } })
  const a = result(0, [x, x]), b = result(3, [y])
  assert.ok(summary([a, b]).includes(table))
  assert.ok(!summary([a, { seed: 3 }]).includes('月次決算1回の平均'))
})

test('集計に比較した両版の変更内容を1回だけ記し、異なる版のシードを混ぜない', () => {
  const row = (seed, head) => ({ seed, stats: {
    timing: { rounds: [{ baseUs: 10, headUs: 8 }] }, history: '同じ',
    revisions: { base: 'abc0001 旧版', head },
  } })
  const head = 'abc0002 工場審査を`月次`へ'
  const table = summary([row(0, head), row(3, head)], 50)
  assert.ok(table.includes('比較元 `abc0001 旧版`'))
  assert.equal(table.split('変更後 `abc0002 工場審査を 月次 へ`').length, 2)
  assert.throws(() => summary([row(0, head), row(3, 'abc0003 別版')], 50), /コミット/)
})

test('TS単独とWasm有効の月次1回を同じセーブで比較し、遅い区間は短縮率を負にする', async () => {
  const { monthlyProbe, pairedReport } = await import('./bench-monthly.mjs')
  const { readFile } = await import('node:fs/promises')
  const plugin = monthlyProbe()
  const path = new URL('../src/sim/index.ts', import.meta.url)
  const source = plugin.transform(await readFile(path, 'utf8'), path.pathname)
  plugin.buildEnd()
  assert.match(source, /probe\.calls\+\+/)
  assert.ok(!source.includes('globalThis.__times'))
  const first = { ts: { production: 4, trade: 3, close: 10 }, mixed: { production: 2, trade: 4, close: 9 } }
  const second = { ts: { production: 12, trade: 2, close: 20 }, mixed: { production: 6, trade: 2, close: 12 } }
  const rows = [first, second].map(pair => ({ pair }))
  const table = pairedReport(rows).join('\n')
  assert.ok(table.includes('月次決算全体 | 15.000 | 10.500 | -4.500 | 30.00%'))
  assert.ok(table.includes('生産・拠点の決算 | 8.000 | 4.000 | -4.000 | 50.00%'))
  assert.ok(table.includes('商取引・会計 | 2.500 | 3.000 | 0.500 | -20.00%'))
  assert.deepEqual(pairedReport([{}]), [])
  assert.throws(() => pairedReport([...rows, {}]), /片側/)
  assert.throws(() => pairedReport([{ pair: { ts: first.ts, mixed: { ...first.mixed, close: 1 } } }]), /区間/)
})
