import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync, gunzipSync } from 'node:zlib'
import { build } from 'vite'
import { marketProbe } from './market-probe.mjs'
import { packetWriter } from './market-packet.mjs'

async function bundle() {
  const outDir = mkdtempSync(join(process.cwd(), 'node_modules/.replay-'))
  try {
    await build({
      configFile: false,
      plugins: [marketProbe()],
      logLevel: 'error',
      publicDir: false,
      build: {
        ssr: 'src/wasm/market-tape.ts',
        outDir,
        rollupOptions: { output: { entryFileNames: 'ref.mjs' } },
      },
    })
    return await import(pathToFileURL(join(outDir, 'ref.mjs')).href)
  } finally {
    rmSync(outDir, { recursive: true, force: true })
  }
}
const {
  start,
  record,
  samples,
  navigation,
  bodyIndex,
  freightRoute,
  orderCatalog,
} = await bundle()
const source = readFileSync('src/wasm/economy.wasm')
const compiled = new WebAssembly.Module(
  readFileSync('src/wasm/market-replay.wasm'),
)
assert.deepEqual(WebAssembly.Module.imports(compiled), [])

function instance(state, mode = 'full', opening, ports) {
  const api = new WebAssembly.Instance(compiled).exports
  const view = (ptr, n) => new Float64Array(api.memory.buffer, ptr, n)
  assert.equal(api.stateBytes(), 127 * 8)
  assert.equal(api.dayBytes(), 83 * 8)
  assert.equal(state.length, 127)
  const trade = mode === 'trade'
  if (trade) {
    assert.ok(navigation.length <= api.navigationLimit())
    view(api.navigationTable(), navigation.length).set(navigation)
    assert.equal(api.configureNavigation(navigation.length), 1)
  }
  const settle = mode === 'settled' || trade
  const book = view(api.tradeBook(), api.tradeBytes() / 8)
  if (ports) book.set(ports)
  const width = api.arrivalBytes() / 8
  const arrivals = view(api.arrivals(), api.arrivalCapacity() * width)
  const receipts = view(api.receiptRows(), api.arrivalCapacity() * 9)
  const inputOps = view(api.decisionInput(), api.decisionCapacity())
  const outputOps = view(api.decisionOutput(), api.decisionCapacity())
  let size = 0,
    outputs = 0,
    loads = 0
  const generated = mode === 'orders' || settle
  const balance = view(api.balanceSheet(), api.balanceBytes() / 8)
  const inputs = view(api.payments(), api.paymentBytes() / 8)
  const invoices = view(api.invoices(), 512 * 5)
  if (settle) {
    assert.equal(opening.length, balance.length)
    balance.set(opening)
  }
  let bills = 0
  const drivers = view(api.orderInput(), api.orderBytes() / 8)
  const orderCheck = view(api.orderCheck(), 160)
  if (generated) view(api.orderCatalog(), orderCatalog.length).set(orderCatalog)
  const ledger = view(api.checkpoint(), 127)
  ledger.set(state)
  const daily = view(api.daily(), 30 * 83)
  const conditions = view(api.conditions(), api.regionSize() / 8)
  const materials = view(api.materials(), 1644 * 2)
  // Use the mapped ledger only for out-of-band history verification.
  const closing = () => [
    ledger[120],
    ledger[5],
    ledger[45],
    ledger[85],
    ledger[125],
  ]
  const display = () =>
    settle ? [...view(api.inspectSettled(5), 8)] : [...view(api.inspect(5), 5)]
  function prepare(days) {
    loads = 0
    size = 0
    outputs = 0
    bills = 0
    let count = 0,
      bytes = 0
    for (const [i, d] of days.entries()) {
      assert.equal(d.input.length, 83)
      if (!trade) daily.set(d.input, 83 * i)
      if (trade) {
        inputOps.set(d.arrivals.operations, size)
        size += d.arrivals.operations.length
        outputs += d.arrivals.results.length
        bytes += d.arrivals.operations.byteLength
        daily.set(d.arrivals.movement, 83 * i)
        for (let j = 80; j < 83; j++) daily[83 * i + j] = d.input[j]
        for (const row of d.arrivals.rows) {
          assert.equal(row.input.length, width - 1)
          arrivals[loads * width] = 2 * i + Number(row.after)
          arrivals.set(row.input, loads * width + 1)
          loads++
          bytes += width * 8
        }
      }
      bytes += 83 * 8
      if (d.frame) {
        const { input, pairs } = d.frame
        assert.equal(input.length, conditions.length)
        if (generated) {
          assert.equal(d.frame.drivers.length, drivers.length)
          drivers.set(d.frame.drivers)
          bytes += drivers.byteLength
          if (settle) {
            const { input, tickets } = d.settlement
            assert.equal(input.length, inputs.length)
            inputs.set(input)
            invoices.set(tickets)
            bills = tickets.length / 5
            bytes += input.byteLength + tickets.byteLength
          }
          for (const { offset, values } of settle
            ? d.frame.localSpans
            : d.frame.spans) {
            conditions.set(values, offset)
            bytes += values.byteLength
          }
        } else {
          conditions.set(input)
          bytes += input.byteLength
        }
        materials.set(pairs)
        bytes += pairs.byteLength
        count = pairs.length / 2
      }
    }
    return {
      count,
      bytes,
      dailyBytes: days.length * 83 * 8,
      worldBytes: (size + loads * width) * 8,
    }
  }
  return {
    ...(mode === 'delta'
      ? packetWriter(api)
      : {
          prepare,
          advance: trade
            ? (n, count) =>
                api.advanceTrade(n, count, bills, loads, size, outputs)
            : settle
              ? (n, count) => api.advanceSettled(n, count, bills)
              : generated
                ? api.advanceOrders
                : api.advance,
        }),
    orderCheck,
    display,
    closing,
    save: () => [...ledger],
    receipts,
    book,
    outputOps,
    funds: () => [...balance],
  }
}

function check(actual, expected) {
  assert.equal(actual.length, expected.length)
  for (let i = 0; i < actual.length; i++) {
    const x = actual[i],
      y = expected[i]
    const tolerance = i >= 120 && i <= 124 ? 0 : 1e-9 * Math.max(1, Math.abs(y))
    assert.ok(
      Number.isFinite(x) && Math.abs(x - y) <= tolerance,
      (expected.length === 127 ? 'day ' + expected[120] : '') +
        ' field ' +
        i +
        ': ' +
        x +
        ' vs ' +
        y,
    )
  }
}
function replay(tape, limit, observe, restart = [], mode = 'full') {
  const trade = mode === 'trade'
  const settle = trade || mode === 'settled'
  let sim = instance(tape.initial, mode, tape.opening)
  let history = []
  let latest = tape.opening
  const settlements = []
  const stats = {
    catalogBytes:
      mode === 'full' || mode === 'delta' ? 0 : orderCatalog.byteLength,
    openingBytes: settle ? tape.opening.length * 8 : 0,
    calls: 0,
    events: 0,
    dispatches: 0,
    arrivals: 0,
    accepted: 0,
    linked: 0,
    surface: 0,
    arrivalBytes: 0,
    navigationBytes: mode === 'trade' ? navigation.byteLength : 0,
    decisions: {},
    decisionBytes: 0,
    inputBytes: 0,
    dailyBytes: 0,
    monthlyBytes: 0,
    displayBytes: 0,
    inputMs: 0,
    wasmMs: 0,
    displayMs: 0,
  }
  let i = 0
  while (i < tape.days.length) {
    const target = Math.min(
      tape.days.length,
      i + limit,
      restart.find((day) => day > i) ?? Infinity,
    )
    const t = performance.now()
    // A request carries at most one closing and ends at any known command.
    const batch = tape.days.slice(i, target)
    const stop = batch.findIndex(
      (d) => d.frame || d.input[81] || d.input[82] >= 0,
    )
    if (stop >= 0) batch.length = stop + 1
    const { count, bytes, dailyBytes, worldBytes = 0 } = sim.prepare(batch)
    const start = performance.now()
    const status = sim.advance(batch.length, count)
    const done = status & 255
    const end = performance.now()
    assert.ok(
      status > 0 && done > 0 && done <= batch.length,
      'advance failed at ' + i,
    )
    if (trade) {
      let v = 0
      for (const day of batch) {
        const { results, kinds, operations } = day.arrivals
        stats.decisionBytes += operations.byteLength
        for (const kind of kinds)
          stats.decisions[kind] = (stats.decisions[kind] ?? 0) + 1
        const start = v
        let op = 0
        for (const y of results) {
          while (day.arrivals.ends[op] <= v - start) op++
          const date =
            (kinds[op] === 8 || kinds[op] === 18) &&
            day.arrivals.ends[op] - 1 > v - start
          const x = sim.outputOps[v++]
          if (
            !Number.isFinite(x) ||
            Math.abs(x - y) > (date ? 0 : 1e-9 * Math.max(1, Math.abs(y)))
          )
            throw Error(
              'day ' +
                day.expected[120] +
                ' decision ' +
                kinds[op] +
                ' field ' +
                (v - start - 1) +
                ' Zig ' +
                x +
                ' TS ' +
                y,
            )
        }
      }
      let k = 0
      for (const day of batch)
        for (const row of day.arrivals.rows) {
          const receipt = [...sim.receipts.subarray(9 * k, 9 * k + 9)]
          receipt.splice(1, 1)
          try {
            check(receipt, row.expected)
          } catch (error) {
            throw Error(
              'day ' +
                day.expected[120] +
                ' arrival ' +
                row.input[0] +
                ' ' +
                error.message +
                ' ' +
                JSON.stringify(row.input),
            )
          }
          if (row.input.at(-2) === 1) stats.dispatches++
          else {
            stats.arrivals++
            if (row.input.at(-1)) stats.linked++
            if (row.input.at(-2) > 1) stats.surface++
          }
          if (receipt[0] > 0) stats.accepted++
          k++
          stats.arrivalBytes += (1 + row.input.length) * 8
        }
      stats.events += k
      assert.equal(sim.book[0], stats.events)
    }
    stats.calls++
    stats.inputBytes += bytes
    stats.dailyBytes += dailyBytes
    stats.monthlyBytes += bytes - dailyBytes - worldBytes
    stats.inputMs += start - t
    stats.wasmMs += end - start
    assert.equal(done, batch.length)
    i += done
    const d = tape.days[i - 1]
    assert.equal(status & 256, d.frame ? 256 : 0)
    assert.equal(status & 512, d.input[81] || d.input[82] >= 0 ? 512 : 0)
    if (d.frame) latest = d.settlement.expected
    if (observe) {
      const t = performance.now()
      const summary = sim.display()
      stats.displayMs += performance.now() - t
      stats.displayBytes += summary.length * 8
      check(summary, [
        i,
        d.expected[5],
        d.expected[45],
        d.expected[85],
        d.expected[125],
        ...(settle ? [latest[5], latest[129], latest[128]] : []),
      ])
    }
    if (d.frame && settle) {
      const actual = sim.funds()
      const expected = d.settlement.expected
      assert.equal(actual.length, expected.length)
      for (const [j, x] of actual.entries()) {
        const y = expected[j]
        if (
          !Number.isFinite(x) ||
          !Number.isFinite(y) ||
          Math.abs(x - y) > 1e-9 * Math.max(1, Math.abs(y))
        )
          assert.fail(
            'day ' + i + ' settlement ' + j + ' Zig ' + x + ' TS ' + y,
          )
      }
      settlements.push(actual)
    }
    if (d.frame && (mode === 'orders' || settle)) {
      for (let j = 0; j < 160; j++) {
        if (
          sim.orderCheck[j] !== d.frame.check[j] &&
          !(
            trade &&
            Math.abs(sim.orderCheck[j] - d.frame.check[j]) <=
              1e-9 * Math.max(1, Math.abs(d.frame.check[j]))
          )
        )
          assert.fail(
            'day ' +
              i +
              ' order/commitment/estimate/target ' +
              j +
              ' Zig ' +
              sim.orderCheck[j] +
              ' TS ' +
              d.frame.check[j],
          )
      }
    }
    if (d.frame) history.push(sim.closing())
    if (limit === 1 || restart.includes(i)) check(sim.save(), d.expected)
    if (restart.includes(i)) {
      const checkpoint = JSON.parse(
        JSON.stringify({
          state: sim.save(),
          history,
          ports: trade ? [...sim.book] : undefined,
          opening: settle ? sim.funds() : undefined,
        }),
      )
      sim = instance(
        checkpoint.state,
        mode,
        checkpoint.opening,
        checkpoint.ports,
      )
      i = checkpoint.state[120]
      history = checkpoint.history
    }
  }
  return {
    result: { history, state: sim.save() },
    stats,
    settlements,
    ports: trade ? [...sim.book] : undefined,
  }
}

// Explicitly exercise bit 31/63, a cleared field and a truncated recipe.
// Compare decoder scratch space even when the simulated order is inactive.
function testPacket(tape) {
  const api = new WebAssembly.Instance(compiled).exports
  const ledger = new Float64Array(api.memory.buffer, api.checkpoint(), 127)
  ledger.set(tape.initial)
  const writer = packetWriter(api)
  const batch = tape.days.slice(0, 29)
  // An all-zero day occupies two masks. The second has only 19 legal bits.
  writer.prepare([{ input: new Float64Array(83) }])
  const masks = new Uint32Array(api.memory.buffer, api.packetBuffer(), 4)
  masks[3] = 0x80000000
  assert.equal(writer.advance(1, 0), -1)
  assert.deepEqual([...ledger], tape.initial)
  const { count } = writer.prepare(batch)
  assert.ok(writer.advance(29, count) > 0)
  const frame = batch.at(-1).frame
  const input = frame.input.slice()
  input[31] = 0
  input[63] = -0
  const pairs = frame.pairs.slice(0, -2)
  const retry = [...tape.days.slice(29, 59)]
  retry[0] = { ...retry[0], input: [...retry[0].input] }
  retry[0].input[82] = -1
  retry[29] = { ...retry[29], frame: { input, pairs } }
  writer.prepare(retry)
  assert.equal(writer.advance(30, pairs.length / 2), -1)
  assert.deepEqual(
    new Float64Array(api.memory.buffer, api.conditions(), input.length),
    input,
  )
  assert.deepEqual(
    new Float64Array(api.memory.buffer, api.materials(), pairs.length),
    pairs,
  )
}
function testTrade(tape) {
  const fast = replay(tape, 30, false, [], 'trade')
  const daily = replay(tape, 1, true, [28, 29, 30, 59, 60, 90], 'trade')
  assert.deepEqual(fast.result, daily.result)
  assert.deepEqual(fast.settlements, daily.settlements)
  assert.deepEqual(fast.ports, daily.ports)
  assert.equal(fast.stats.decisions[17] ?? 0, fast.stats.dispatches)
  const { inputBytes, dailyBytes, monthlyBytes, arrivalBytes, decisionBytes } =
    fast.stats
  assert.equal(
    inputBytes,
    dailyBytes + monthlyBytes + arrivalBytes + decisionBytes,
  )
  console.log(
    'arrivals',
    fast.stats.arrivals,
    'accepted',
    fast.stats.accepted,
    fast.stats.decisions,
    fast.stats.decisionBytes,
  )
  return fast
}
// Isolate the freight planner from the availability of tugs in a young world.
function testFreight(tape) {
  const sim = instance(tape.initial, 'trade', tape.opening)
  const first = tape.days[0]
  const earth = bodyIndex('earth'),
    mars = bodyIndex('mars')
  const day = 9720.5
  const route = freightRoute(null, 'earth', 'mars', day, 1, 3, 100)
  assert.ok(route?.cruise)
  function request(ops) {
    const arrivals = {
      ...first.arrivals,
      operations: new Float64Array(ops),
      results: [0, 0, 0],
      rows: [],
    }
    const { count } = sim.prepare([{ ...first, arrivals }])
    return sim.advance(1, count)
  }
  const args = [18, 10, earth, mars, day, 1, 3, 100, 0, 1, 0, 0]
  const prior = [...sim.book]
  assert.equal(request([11, 8, 0, 0, 16, 0.05, 100, 16, 0, 0, 17, 0]), -1)
  assert.deepEqual([...sim.book], prior)
  assert.deepEqual(sim.save(), tape.initial)
  assert.ok(request(args) > 0)
  check(sim.outputOps.slice(0, 3), [route.depart, route.arrive, route.dv])
}
function test(tape) {
  testFreight(tape)
  const verified = testTrade(tape).stats
  assert.ok(
    verified.dispatches > 0 &&
      verified.arrivals > 0 &&
      verified.surface > 0 &&
      verified.decisions[12] > 0 &&
      verified.decisions[13] > 0 &&
      verified.decisions[14] > 0 &&
      verified.decisions[10] > 0,
  )
  testPacket(tape)
  const settlementSim = instance(tape.initial, 'settled', tape.opening)
  const firstMonth = tape.days.slice(0, 29)
  const last = firstMonth.at(-1)
  const badTicket = {
    ...last,
    settlement: {
      ...last.settlement,
      tickets: [...last.settlement.tickets, 128, 0, 1, 0, 0],
    },
  }
  const failed = settlementSim.prepare([...firstMonth.slice(0, -1), badTicket])
  assert.equal(settlementSim.advance(firstMonth.length, failed.count), -1)
  assert.deepEqual(settlementSim.save(), tape.initial)
  assert.deepEqual(settlementSim.funds(), tape.opening)
  const retried = settlementSim.prepare(firstMonth)
  assert.equal(
    settlementSim.advance(firstMonth.length, retried.count),
    29 + 256 + 512,
  )
  check(settlementSim.save(), last.expected)
  const daily = replay(tape, 1, true)
  const fast = replay(tape, 30, false)
  const resumed = replay(tape, 30, true, [28, 29, 30, 59, 60])
  const settled = replay(tape, 30, false, [], 'settled')
  assert.deepEqual(settlementSim.funds(), settled.settlements[0])
  assert.deepEqual(settled.result, daily.result)
  for (const run of [
    replay(tape, 1, true, [], 'settled'),
    replay(tape, 30, true, [28, 29, 30, 59, 60], 'settled'),
  ]) {
    assert.deepEqual(run.result, settled.result)
    assert.deepEqual(run.settlements, settled.settlements)
  }
  const generated = replay(tape, 30, false, [], 'orders')
  assert.deepEqual(generated.result, daily.result)
  assert.deepEqual(replay(tape, 1, true, [], 'orders').result, daily.result)
  assert.deepEqual(
    replay(tape, 30, true, [28, 29, 30, 59, 60], 'orders').result,
    daily.result,
  )
  assert.ok(
    generated.stats.inputBytes + generated.stats.catalogBytes <
      fast.stats.inputBytes,
  )
  const packed = replay(tape, 30, false, [], 'delta')
  assert.deepEqual(packed.result, daily.result)
  assert.deepEqual(replay(tape, 1, true, [], 'delta').result, daily.result)
  assert.deepEqual(
    replay(tape, 30, true, [28, 29, 30, 59, 60], 'delta').result,
    daily.result,
  )
  assert.equal(packed.stats.calls, fast.stats.calls)
  assert.ok(packed.stats.dailyBytes < fast.stats.dailyBytes)
  assert.ok(packed.stats.monthlyBytes < fast.stats.monthlyBytes)
  console.log(
    'input bytes',
    fast.stats.inputBytes,
    '→',
    packed.stats.inputBytes,
  )
  const trial = instance(tape.initial, 'delta')
  const first = trial.prepare(tape.days.slice(0, 29))
  assert.equal(trial.advance(29, first.count, first.bytes / 8 - 1), -1)
  assert.equal(trial.advance(29, first.count, first.bytes / 8 + 1), -1)
  assert.deepEqual(trial.save(), tape.initial)
  assert.equal(trial.advance(29, first.count), 29 + 256 + 512)
  const command = trial.prepare(tape.days.slice(29, 30))
  assert.equal(trial.advance(1, command.count), 1 + 512)
  const second = tape.days.slice(30, 59)
  const before = trial.save()
  const badInput = second[0].input.slice()
  badInput[0] = -before[0] - 1
  const bad = trial.prepare([{ input: badInput }, ...second.slice(1)])
  assert.equal(trial.advance(29, bad.count), -1)
  assert.deepEqual(trial.save(), before)
  const retry = trial.prepare(second)
  assert.equal(trial.advance(29, retry.count), 29 + 256)
  check(trial.save(), second.at(-1).expected)
  assert.deepEqual(fast.result, daily.result)
  assert.deepEqual(resumed.result, daily.result)
  assert.equal(fast.result.history.length, 3)
  assert.equal(fast.stats.calls, 5)
  assert.equal(fast.result.state[124], 3)
  assert.ok(fast.result.state[125] > 0)
  const sim = instance(tape.initial)
  const batch = tape.days.slice(0, 29)
  const { count } = sim.prepare(batch)
  assert.equal(sim.advance(29, count - 1), -1)
  assert.deepEqual(sim.save(), tape.initial)
  assert.equal(sim.advance(31, count), -1)
  assert.deepEqual(sim.save(), tape.initial)
  // An overlong but valid request must stop before the next day's command.
  sim.prepare(tape.days.slice(0, 30))
  assert.equal(sim.advance(30, count), 29 + 256 + 512)
  check(sim.save(), batch.at(-1).expected)
  const invalid = instance(tape.initial)
  const input = tape.days[0].input.slice()
  input[0] = -tape.initial[0] - 1
  invalid.prepare([{ input }])
  assert.equal(invalid.advance(1, 0), -1)
  assert.deepEqual(invalid.save(), tape.initial)
  assert.equal(fast.stats.displayBytes, 0)
  assert.equal(fast.stats.inputBytes, daily.stats.inputBytes)
  console.log(tape.id, '100 days, 3 closings, 3 interventions, 5 calls')
}

// Execute identical requests on fresh instances. Allocate and restore outside
// timing. Include packet encoding and decoding, and exclude display and checks.
function measure(tape, mode, expected, balances, ports) {
  const runs = Array.from({ length: 16 }, () =>
    instance(tape.initial, mode, tape.opening),
  )
  let inputMs = 0,
    wasmMs = 0,
    inputBytes = 0
  const before = process.cpuUsage()
  for (const sim of runs) {
    let i = 0
    while (i < tape.days.length) {
      const t = performance.now()
      const days = tape.days.slice(i, i + 30)
      const end = days.findIndex((d) => d.frame)
      if (end >= 0) days.length = end + 1
      const { count, bytes } = sim.prepare(days)
      const t1 = performance.now()
      const status = sim.advance(days.length, count)
      const done = status & 255
      const t2 = performance.now()
      if (status < 0 || done !== days.length)
        throw Error('再生が途中で停止しました')
      inputMs += t1 - t
      wasmMs += t2 - t1
      inputBytes += bytes
      i += done
    }
  }
  const cpu = process.cpuUsage(before)
  for (const sim of runs) {
    assert.deepEqual(sim.save(), expected)
    if (mode === 'settled' || ports) assert.deepEqual(sim.funds(), balances)
    if (ports) assert.deepEqual([...sim.book], ports)
  }
  return {
    mode,
    bytes: inputBytes / runs.length,
    inputUs: (inputMs * 1000) / runs.length,
    wasmUs: (wasmMs * 1000) / runs.length,
    cpuUs: (cpu.user + cpu.system) / runs.length,
  }
}

function profile(tape) {
  const trade = testTrade(tape)
  const reference = replay(tape, 1, true)
  const dense = replay(tape, 30, false)
  const packed = replay(tape, 30, false, [], 'delta')
  assert.deepEqual(packed.result, reference.result)
  assert.deepEqual(dense.result, reference.result)
  const orders = replay(tape, 30, false, [], 'orders')
  assert.deepEqual(orders.result, reference.result)
  const settled = replay(tape, 30, false, [], 'settled')
  const resumed = replay(tape, 1, true, [29, 30, 31, 60, 90], 'settled')
  assert.deepEqual(settled.result, reference.result)
  assert.deepEqual(resumed.result, settled.result)
  assert.deepEqual(resumed.settlements, settled.settlements)
  const run = (mode) =>
    mode === 'trade'
      ? measure(
          tape,
          mode,
          trade.result.state,
          trade.settlements.at(-1),
          trade.ports,
        )
      : measure(tape, mode, reference.result.state, settled.settlements.at(-1))
  const rounds = []
  for (let i = 0; i < 12; i++) {
    const modes =
      i % 2
        ? ['trade', 'settled', 'orders', 'delta', 'full']
        : ['full', 'delta', 'orders', 'settled', 'trade']
    const result = Object.fromEntries(modes.map((mode) => [mode, run(mode)]))
    if (i < 2) continue
    rounds.push(result)
  }
  return {
    calls: dense.stats.calls,
    full: dense.stats,
    delta: packed.stats,
    orders: orders.stats,
    settled: settled.stats,
    trade: trade.stats,
    rounds,
  }
}

if (process.argv[2] === '--profile') {
  const seed = Number(process.argv[3])
  assert.ok(Number.isInteger(seed) && seed >= 0 && seed < 2 ** 32)
  const { saves, id } = samples(seed)
  const results = []
  for (const save of saves) {
    let result
    try {
      result = profile(record(save, source, 120, id))
    } catch (error) {
      // Only synthetic Bench worlds, never the --save input.
      if (process.env.REPLAY_FAILURE_DIR) {
        for (const sample of saves)
          writeFileSync(
            join(
              process.env.REPLAY_FAILURE_DIR,
              id + '-' + sample.world.day + '.json.gz',
            ),
            gzipSync(JSON.stringify(sample)),
          )
      }
      throw error
    }
    results.push({ day: save.world.day, ...result })
    console.log(
      id,
      save.world.day,
      result.full.inputBytes,
      '→',
      result.trade.inputBytes,
      'bytes',
    )
  }
  writeFileSync('bench-stats.json', JSON.stringify({ seed, id, results }))
} else if (process.argv[2] === '--save') {
  const [, , , path, id] = process.argv
  const data = readFileSync(path)
  const save = JSON.parse(
    data[0] === 31 && data[1] === 139 ? gunzipSync(data) : data,
  )
  const tape = record(save, source, 120, id)
  const trade = testTrade(tape)
  const daily = replay(tape, 1, true)
  const batch = replay(tape, 30, false)
  const display = replay(tape, 30, true)
  const settled = replay(tape, 30, true, [], 'settled')
  assert.deepEqual(settled.result, daily.result)
  const generated = replay(tape, 30, true, [], 'orders')
  assert.deepEqual(generated.result, daily.result)
  const packed = replay(tape, 30, true, [], 'delta')
  assert.deepEqual(packed.result, daily.result)
  assert.deepEqual(batch.result, daily.result)
  assert.deepEqual(display.result, daily.result)
  console.log(
    JSON.stringify({
      day: save.world.day,
      id: tape.id,
      daily: daily.stats,
      batch: batch.stats,
      display: display.stats,
      generated: generated.stats,
      settled: settled.stats,
      packed: packed.stats,
      trade: trade.stats,
    }),
  )
} else {
  for (const seed of [2026, 0]) {
    const save = JSON.parse(JSON.stringify(start(seed)))
    test(record(save, source, 100, undefined, true))
  }
}
