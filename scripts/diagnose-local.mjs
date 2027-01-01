// A diagnostic only. Instrumentation changes timings, so never combine these
// results with ordinary Bench measurements.
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { Session } from 'node:inspector/promises'
import { SourceMap } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { PerformanceObserver } from 'node:perf_hooks'
import { setImmediate } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { build } from 'vite'
import { configureMemory } from './bench-conditions.mjs'
import { samples } from './local-samples.mjs'
import { measureMonthly } from './monthly-bench.mjs'

const [root, output, seedText, daysText = '3653', warmText = '1096'] = process.argv.slice(2)
const seed = Number(seedText), days = Number(daysText), warm = Number(warmText)
if (!root || !output || !seedText || !Number.isSafeInteger(seed) || seed < 0 ||
    seed > 0xffffffff || !Number.isSafeInteger(days) || days < 60 ||
    !Number.isSafeInteger(warm) || warm < 60) {
  throw Error('diagnose-local.mjs <repo> <output.json> <seed> [days>=60] [warm>=60]')
}
const cpuIntervalUs = 250
const heapIntervalBytes = 32768
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')

async function capture(kind, run, map) {
  const cpu = kind === 'cpu'
  const session = new Session()
  const events = []
  const observer = new PerformanceObserver(list => events.push(...list.getEntries()))
  session.connect()
  try {
    if (cpu) {
      await session.post('Profiler.enable')
      await session.post('Profiler.setSamplingInterval', { interval: cpuIntervalUs })
    }
    observer.observe({ entryTypes: ['gc'] })
    if (cpu) await session.post('Profiler.start')
    else await session.post('HeapProfiler.startSampling', {
      samplingInterval: heapIntervalBytes,
      includeObjectsCollectedByMajorGC: true,
      includeObjectsCollectedByMinorGC: true,
    })
    const start = performance.now()
    const { economy, ...timing } = await run()
    const end = performance.now()
    const { profile } = await session.post(cpu ? 'Profiler.stop' : 'HeapProfiler.stopSampling')
    await setImmediate()
    events.push(...observer.takeRecords())
    const gc = events.filter(e => e.startTime >= start && e.startTime < end)
    return {
      history: hash(economy), months: economy.length, timing,
      gcCount: gc.length, gcElapsedMs: gc.reduce((sum, e) => sum + e.duration, 0),
      ...samples(profile, kind, map),
    }
  } finally {
    observer.disconnect()
    session.disconnect()
  }
}

const outDir = await mkdtemp(join(tmpdir(), 'sim-sample-'))
try {
  await build({
    root: resolve(root), configFile: false, publicDir: false, logLevel: 'error',
    build: {
      ssr: 'src/worker/monthlyBench.ts', sourcemap: 'hidden', outDir,
      rollupOptions: { output: { entryFileNames: 'sim.mjs' } },
    },
  })
  const bundle = join(outDir, 'sim.mjs')
  const map = new SourceMap(JSON.parse(await readFile(bundle + '.map', 'utf8')))
  configureMemory('shared')
  const sim = await import(pathToFileURL(bundle).href)
  const run = (w, n) => measureMonthly(sim, bundle, w, n, 'worker')
  await run(sim.createWorld(seed), warm)
  const result = {
    node: process.version, seed, days, warm, cpuIntervalUs, heapIntervalBytes,
    bundleHash: createHash('sha256').update(await readFile(bundle)).digest('hex'),
  }
  for (const kind of ['cpu', 'heap']) {
    const world = sim.createWorld(seed)
    const row = await capture(kind, () => run(world, days), map)
    result[kind] = { ...row, world: hash(sim.exportWorld(world)) }
  }
  if (result.cpu.history !== result.heap.history || result.cpu.world !== result.heap.world)
    throw Error('CPU診断と割り当て診断で月別指標または最終世界が不一致')
  await writeFile(output, JSON.stringify(result) + '\n')
} finally {
  await rm(outDir, { recursive: true, force: true })
}
