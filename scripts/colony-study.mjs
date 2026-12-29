import { isDeepStrictEqual } from 'node:util'
import { engine } from './fleet-audit.mjs'
import { performance } from 'node:perf_hooks'

const days = Number(process.argv[2] ?? 360)
const seed = Number(process.argv[3] ?? 2026)
const mode = process.argv[4] ?? 'return'
if (!Number.isInteger(days) || days <= 0 || !Number.isInteger(seed))
  throw Error('正の整数日数と整数シードを指定')
const { trial, advance, restore, report, utilityMeter } = await engine(
  'scripts/colony-study.ts',
)
for (const setting of ['observe', mode]) {
  const w = trial(seed, setting)
  const utilities = mode === 'utilities' ? utilityMeter() : undefined
  if (utilities && setting === 'observe') w.utilityControl = true
  const usage = process.cpuUsage()
  let peakMs = 0
  for (let i = 0; i < days; i += 30) {
    const start = performance.now()
    advance(w, Math.min(30, days - i), utilities)
    peakMs = Math.max(peakMs, performance.now() - start)
  }
  const { user, system } = process.cpuUsage(usage)
  const saved = JSON.stringify(w)
  const result = {
    seed,
    days,
    setting,
    cpuMs: (user + system) / 1000,
    peakMs,
    rss: process.memoryUsage().rss,
    bytes: Buffer.byteLength(saved),
    utilities,
    ...report(w),
  }
  const copy = restore(JSON.parse(saved))
  advance(w, 30)
  advance(copy, 30)
  if (
    !isDeepStrictEqual(
      JSON.parse(JSON.stringify(w)),
      JSON.parse(JSON.stringify(copy)),
    )
  )
    throw Error('再開後に差異')
  console.log(JSON.stringify(result))
}
