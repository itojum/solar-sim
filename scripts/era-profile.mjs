import { Session } from 'node:inspector/promises'
import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'vite'
import { configureMemory } from './bench-conditions.mjs'
import { measureMonthly } from './monthly-bench.mjs'
import { closingTimes, eraVolumes, monthlyTraffic, stages } from './era-stats.mjs'

const seed = Number(process.argv[2])
if (!Number.isInteger(seed) || seed < 0 || seed > 4294967295) throw Error('invalid seed')
const years = Number(process.argv[3] ?? 200)
if (![10, 200].includes(years)) throw Error('expected 10 or 200 years')
const days = Math.round(years * 365.25)
const outDir = await mkdtemp(join(tmpdir(), 'solar-era-'))
const session = new Session()
session.connect()
try {
  await build({
    configFile: false, publicDir: false, logLevel: 'error',
    build: { ssr: 'src/worker/monthlyBench.ts', outDir,
      rollupOptions: { output: { entryFileNames: 'sim.mjs' } } },
  })
  configureMemory('shared')
  const bundle = join(outDir, 'sim.mjs')
  const sim = await import(pathToFileURL(bundle).href)
  const run = (world, n, observe) =>
    measureMonthly(sim, bundle, world, n, 'worker', observe, () => {}, { afterDay: observe?.afterDay })
  await run(sim.createWorld(seed), 1096)
  const world = sim.createWorld(seed)
  const rows = []
  const times = []
  const volumes = eraVolumes()
  const thread = async worker => {
    const { user, system } = await worker.cpuUsage()
    return user + system
  }
  let worker, last = { day: 0, cpuUs: 0, progressUs: 0, wallUs: 0, missed: 0 }
  const traffic = monthlyTraffic()
  const observe = {
    traffic,
    next: Math.min(days, 7305),
    async begin(w) {
      worker = w
      last.workerUs = await thread(worker)
      await session.post('Profiler.enable')
      await session.post('Profiler.setSamplingInterval', { interval: 1000 })
      await session.post('Profiler.start')
    },
    afterDay: volumes.afterDay,
    closing() { volumes.closing(world) },
    monthEnd(ms) { times.push(ms) },
    async interval(day, counters) {
      const messages = traffic.take()
      const { profile } = await session.post('Profiler.stop')
      const workerUs = await thread(worker)
      const delta = day - last.day
      const detail = {}
      const row = {
        day, days: delta, messages, volumes: volumes.take(), closingMs: closingTimes(times),
        cpuMsPerDay: (counters.cpuUs - last.cpuUs) / (1000 * delta),
        progressMsPerDay: (counters.progressUs - last.progressUs) / (1000 * delta),
        workerMsPerDay: (workerUs - last.workerUs) / (1000 * delta),
        wallMsPerDay: (counters.wallUs - last.wallUs) / (1000 * delta),
        missed: counters.missed - last.missed,
        bases: Object.keys(world.bases).length, ships: Object.keys(world.ships).length,
        firms: Object.values(world.companies ?? {}).filter(c => !c.closed).length,
        samples: stages(profile, detail), detail,
      }
      rows.push(row)
      console.log(JSON.stringify(row))
      last = { day, workerUs, ...counters }
      times.length = 0
      this.next = Math.min(days, day + 7305)
      if (day < days) await session.post('Profiler.start')
    },
  }
  const { economy, ...timing } = await run(world, days, observe)
  const messages = direction => rows.reduce((n, row) => n + row.messages[direction].count, 0)
  if (messages('requests') !== timing.sent || messages('replies') !== timing.replies)
    throw Error('年代別の通信件数と月次Workerの送受信件数が一致しません')
  const hash = createHash('sha256').update(JSON.stringify([economy, sim.exportWorld(world)])).digest('hex')
  const revision = (await promisify(execFile)('git', ['rev-parse', 'HEAD'])).stdout.trim()
  console.log(JSON.stringify({ revision, seed, days, hash, timing }))
  await writeFile('era-' + seed + '.json', JSON.stringify({
    revision, node: process.version, seed, days, rows, timing, hash,
  }, null, 2))
} finally {
  session.disconnect()
  await rm(outDir, { recursive: true, force: true })
}
