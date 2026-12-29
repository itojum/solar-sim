import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'vite'

async function bundle() {
  const outDir = mkdtempSync(join(process.cwd(), 'node_modules/.closed-'))
  try {
    await build({
      configFile: false,
      logLevel: 'error',
      publicDir: false,
      build: {
        ssr: 'src/wasm/closed-reference.ts',
        outDir,
        rollupOptions: { output: { entryFileNames: 'ref.mjs' } },
      },
    })
    return await import(pathToFileURL(join(outDir, 'ref.mjs')).href)
  } finally {
    rmSync(outDir, { recursive: true, force: true })
  }
}
const { catalog, reference } = await bundle()
const moduleWasm = new WebAssembly.Module(readFileSync('src/wasm/closed.wasm'))
assert.deepEqual(WebAssembly.Module.imports(moduleWasm), [])
assert.equal(catalog.length, 40)
function wasm(n) {
  const api = new WebAssembly.Instance(moduleWasm).exports
  const view = (ptr, size) => new Float64Array(api.memory.buffer, ptr, size)
  const items = view(api.items(), 240)
  const inputs = view(api.inputs(), 3200)
  let count = 0
  for (const [i, c] of catalog.entries()) {
    for (const pair of c.recipe) inputs.set(pair, 2 * count++)
    items.set(
      [c.price, c.normal, c.retail, c.decay, Number(c.hazard), count],
      6 * i,
    )
  }
  const reset = () => assert.equal(api.reset(n, count), 1)
  reset()
  return {
    reset,
    step: api.step,
    prepare(events) {
      view(api.schedule(), events.length).set(events)
    },
    advance(events) {
      return api.advance(events.length / 2)
    },
    report() {
      return view(api.report(), 482 * n).slice()
    },
  }
}
function match(a, b, label) {
  assert.equal(a.length, b.length)
  for (let i = 0; i < a.length; i++) {
    if (!Number.isFinite(a[i]) || a[i] !== b[i])
      assert.fail(
        label +
          ' market ' +
          Math.floor(i / 482) +
          ' field ' +
          (i % 482) +
          ' TS ' +
          a[i] +
          ' Zig ' +
          b[i],
      )
  }
}
function series(seed, months) {
  let x = seed
  const random = () =>
    (x = (Math.imul(x, 1664525) + 1013904223) >>> 0) / 2 ** 32
  const events = new Float64Array(2 * months)
  for (let i = 0; i < months; i++) {
    events[2 * i] = i % 101 === 30 ? 0 : 0.6 + random() * 0.8
    events[2 * i + 1] = i % 73 < 4 ? 0 : 0.6 + random() * 0.8
  }
  return events
}
function test() {
  const ts = reference(2),
    zig = wasm(2)
  const initial = ts.report()
  let previous = initial
  match(initial, zig.report(), 'initial')
  assert.ok(Number.isNaN(zig.step(-1, 1)))
  match(initial, zig.report(), 'invalid')
  const events = series(2026, 125)
  for (let j = 0; j < events.length; j += 2) {
    const a = ts.step(events[j], events[j + 1]),
      b = zig.step(events[j], events[j + 1])
    const now = zig.report()
    match(ts.report(), now, 'month ' + (j / 2 + 1))
    assert.equal(a, b)
    let sales = 0
    for (const k of [0, 482]) {
      for (let i = k + 5; i < k + 40; i++) {
        const balance =
          previous[i] +
          now[i + 280] -
          now[i + 240] -
          now[i + 320] -
          now[i + 360]
        assert.ok(now[i] >= 0 && Math.abs(now[i] - balance) < 1e-8)
        sales += previous[i + 40] * now[i + 320]
      }
    }
    assert.equal(b, sales)
    previous = now
  }
  assert.ok(
    previous[480] > 0 &&
      previous[481] > 0 &&
      previous.slice(280, 320).some((x) => x > 0),
  )
  zig.reset()
  match(initial, zig.report(), 'reset')
  zig.prepare(events)
  assert.equal(zig.advance(events), reference(2).advance(events))
  match(previous, zig.report(), 'batch')
  console.log('125 monthly reports and batch agree')
}
test()

// Both implementations keep state across intervals. Keep setup, verification
// and schedule uploads outside CPU/wall timing.
function run(engine, mode, events, expected) {
  const sim = engine === 'ts' ? reference(40) : wasm(40)
  const intervals = []
  let start = 0
  for (let i = 1; i <= 10; i++) {
    const end = Math.floor(((events.length / 2) * i) / 10) * 2
    const part = events.subarray(start, end)
    if (mode === 'batch') sim.prepare?.(part)
    let sales = 0,
      sample = 0
    const before = process.cpuUsage()
    const t = performance.now()
    if (mode === 'batch') sales = sim.advance(part)
    else
      for (let j = 0; j < part.length; j += 2) {
        sales += sim.step(part[j], part[j + 1])
        if (mode === 'snapshot') sample += sim.report()[480]
      }
    const wall = performance.now() - t
    const cpu = process.cpuUsage(before)
    const state = sim.report()
    assert.ok(Number.isFinite(sales) && sales > 0)
    if (!expected[i]) {
      expected[i] = { sales, state }
    } else {
      assert.equal(sales, expected[i].sales)
      match(expected[i].state, state, engine + ' ' + mode + ' interval ' + i)
    }
    if (mode === 'snapshot') {
      expected[i].sample ??= sample
      assert.equal(sample, expected[i].sample)
    }
    intervals.push({
      months: part.length / 2,
      cpuMs: (cpu.user + cpu.system) / 1000,
      wallMs: wall,
      sales,
    })
    start = end
  }
  return {
    engine,
    mode,
    cpuMs: intervals.reduce((sum, x) => sum + x.cpuMs, 0),
    intervals,
  }
}
function benchmark(seed) {
  assert.ok(Number.isSafeInteger(seed))
  const events = series(seed, 2435)
  const modes = ['batch', 'monthly', 'snapshot']
  const engines = ['ts', 'zig']
  const warm = []
  for (const mode of modes)
    for (const engine of engines)
      run(engine, mode, events.subarray(0, 500), warm)
  const expected = [],
    runs = []
  for (let round = 0; round < 4; round++) {
    for (let j = 0; j < modes.length; j++) {
      const mode = modes[(j + round) % modes.length]
      for (const engine of round % 2 ? engines.toReversed() : engines) {
        const result = run(engine, mode, events, expected)
        console.log(
          round + 1,
          mode,
          engine,
          result.cpuMs.toFixed(2),
          'ms CPU  ',
        )
        runs.push({ round, ...result })
      }
    }
  }
  writeFileSync(
    'bench-stats.json',
    JSON.stringify({ seed, node: process.version, markets: 40, runs }),
  )
}
if (process.argv[2] === '--seed') benchmark(Number(process.argv[3]))
