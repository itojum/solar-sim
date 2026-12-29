import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { build } from 'vite'
import { packetWriter } from './market-packet.mjs'

async function bundle() {
  const outDir = mkdtempSync(join(process.cwd(), 'node_modules/.replay-'))
  try {
    await build({
      configFile: false,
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
const { start, record, samples } = await bundle()
const source = readFileSync('src/wasm/economy.wasm')
const compiled = new WebAssembly.Module(
  readFileSync('src/wasm/market-replay.wasm'),
)
assert.deepEqual(WebAssembly.Module.imports(compiled), [])

function instance(state, packed = false) {
  const api = new WebAssembly.Instance(compiled).exports
  const view = (ptr, n) => new Float64Array(api.memory.buffer, ptr, n)
  assert.equal(api.stateBytes(), 127 * 8)
  assert.equal(api.dayBytes(), 83 * 8)
  assert.equal(state.length, 127)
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
  const display = () => [...view(api.inspect(5), 5)]
  function prepare(days) {
    let count = 0,
      bytes = 0
    for (const [i, d] of days.entries()) {
      assert.equal(d.input.length, 83)
      daily.set(d.input, 83 * i)
      bytes += 83 * 8
      if (d.frame) {
        const { input, pairs } = d.frame
        assert.equal(input.length, conditions.length)
        conditions.set(input)
        materials.set(pairs)
        bytes += input.byteLength + pairs.byteLength
        count = pairs.length / 2
      }
    }
    return { count, bytes, dailyBytes: days.length * 83 * 8 }
  }
  return {
    ...(packed ? packetWriter(api) : { prepare, advance: api.advance }),
    display,
    closing,
    save: () => [...ledger],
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
      'day ' + expected[120] + ' field ' + i + ': ' + x + ' vs ' + y,
    )
  }
}
function replay(tape, limit, observe, restart = [], packed = false) {
  let sim = instance(tape.initial, packed)
  const history = []
  const stats = {
    calls: 0,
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
    const { count, bytes, dailyBytes } = sim.prepare(batch)
    const start = performance.now()
    const status = sim.advance(batch.length, count)
    const done = status & 255
    const end = performance.now()
    assert.ok(
      status > 0 && done > 0 && done <= batch.length,
      'advance failed at ' + i,
    )
    stats.calls++
    stats.inputBytes += bytes
    stats.dailyBytes += dailyBytes
    stats.monthlyBytes += bytes - dailyBytes
    stats.inputMs += start - t
    stats.wasmMs += end - start
    assert.equal(done, batch.length)
    i += done
    const d = tape.days[i - 1]
    assert.equal(status & 256, d.frame ? 256 : 0)
    assert.equal(status & 512, d.input[81] || d.input[82] >= 0 ? 512 : 0)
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
      ])
    }
    if (d.frame) history.push(sim.closing())
    if (limit === 1 || restart.includes(i)) check(sim.save(), d.expected)
    if (restart.includes(i))
      sim = instance(JSON.parse(JSON.stringify(sim.save())), packed)
  }
  return { result: { history, state: sim.save() }, stats }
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
function test(tape) {
  testPacket(tape)
  const daily = replay(tape, 1, true)
  const fast = replay(tape, 30, false)
  const resumed = replay(tape, 30, true, [28, 29, 30, 59, 60])
  const packed = replay(tape, 30, false, [], true)
  assert.deepEqual(packed.result, daily.result)
  assert.deepEqual(replay(tape, 1, true, [], true).result, daily.result)
  assert.deepEqual(
    replay(tape, 30, true, [28, 29, 30, 59, 60], true).result,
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
  const trial = instance(tape.initial, true)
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
function measure(tape, packed, expected) {
  const runs = Array.from({ length: 64 }, () => instance(tape.initial, packed))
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
  for (const sim of runs) assert.deepEqual(sim.save(), expected)
  return {
    packed,
    bytes: inputBytes / runs.length,
    inputUs: (inputMs * 1000) / runs.length,
    wasmUs: (wasmMs * 1000) / runs.length,
    cpuUs: (cpu.user + cpu.system) / runs.length,
  }
}

function profile(tape) {
  const reference = replay(tape, 1, true)
  const dense = replay(tape, 30, false)
  const packed = replay(tape, 30, false, [], true)
  assert.deepEqual(packed.result, reference.result)
  assert.deepEqual(dense.result, reference.result)
  const run = (mode) => measure(tape, mode, reference.result.state)
  const rounds = []
  for (let i = 0; i < 12; i++) {
    const result = (i % 2 ? [true, false] : [false, true]).map(run)
    if (i < 2) continue
    const [full, delta] = i % 2 ? result.reverse() : result
    rounds.push({ full, delta })
  }
  return {
    calls: dense.stats.calls,
    full: dense.stats,
    delta: packed.stats,
    rounds,
  }
}

if (process.argv[2] === '--profile') {
  const seed = Number(process.argv[3])
  assert.ok(Number.isInteger(seed) && seed >= 0 && seed < 2 ** 32)
  const { saves, id } = samples(seed)
  const results = []
  for (const save of saves) {
    const result = profile(record(save, source, 120, id))
    results.push({ day: save.world.day, ...result })
    console.log(
      id,
      save.world.day,
      result.full.inputBytes,
      '→',
      result.delta.inputBytes,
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
  const daily = replay(tape, 1, true)
  const batch = replay(tape, 30, false)
  const display = replay(tape, 30, true)
  const packed = replay(tape, 30, true, [], true)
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
      packed: packed.stats,
    }),
  )
} else {
  for (const seed of [2026, 0]) {
    const save = JSON.parse(JSON.stringify(start(seed)))
    test(record(save, source, 100, undefined, true))
  }
}
