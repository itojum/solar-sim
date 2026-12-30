import { residentProbe, residentReport } from './resident-bench.mjs'
import { geometricMean, historyLabel, percent, revisionReport } from './bench-summary.mjs'
import { employmentStats } from './employment-stats.mjs'
import { industryStats } from './industry-stats.mjs'
import { structure, footprintReport } from './bench-footprint.mjs'
import { orderedLayout } from './bench-layout.mjs'
import { deoptReport } from './deopt.mjs'
import { allocations, profile } from './profile.mjs'
import { markets } from './market-stats.mjs'
// 2つの版の計算時間を同じマシンで比べ、結果をMarkdownで標準出力に書く。
// 使い方と読み方は docs/verification.md を参照。
import {
  closingStats,
  snapshot,
  statisticsRecord,
  statisticsReport,
  profileReport,
} from './bench-stats.mjs'
import { readFile, writeFile } from 'node:fs/promises'
import { execFileSync, fork } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { cpus } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

if (process.send) await measure(process.argv[2])
else await main()

function hash(world) {
  return createHash('sha256').update(JSON.stringify(world)).digest('hex')
}

function revision(dir) {
  if (!existsSync(join(dir, '.git'))) return
  return execFileSync('git', ['log', '-1', '--format=%h %s'], {
    cwd: dir, encoding: 'utf8',
  }).trim()
}

// メモリの状態が混ざらないよう、版ごとに別のプロセスで計算する。
async function measure(bundle) {
  const sim = await import(pathToFileURL(bundle).href)
  const { createWorld, step, bodyNames, worldProductivity, watchEmployerHires } = sim
  const mode = process.argv[4]
  if (mode) {
    globalThis.__closes = []
    globalThis.__closing = {}
  }
  const file = process.argv[3]
  const bytes = file && await readFile(file)
  let engine = bytes ? sim.createEngine(bytes, undefined, mode ? 'live' : 'markets') : undefined
  if (file) sim.setEngine(engine)
  let finalWorld
  process.on('message', async ({ seed, days, statistics, diagnose, handoff, daily }) => {
    if (diagnose === 'handoff') {
      const { measureHandoff, handoffProbe } = await import('./bench-handoff.mjs')
      const probe = await bundleStep(handoff.root, handoff.out, true, handoffProbe())
      const { monthlyProbe, pairedMonths } = await import('./bench-monthly.mjs')
      const month = await bundleStep(handoff.root, handoff.out + '-monthly', true, monthlyProbe())
      const compare = await pairedMonths(month, bytes)
      process.send(await measureHandoff(probe, bytes, JSON.stringify(finalWorld), 16, 32, compare))
      return
    }
    if (diagnose === 'late') {
      // Both final hashes and timings have reached the parent. Advance the
      // actual warm world without a save/load or a second 200-year run.
      const breakdown = await profile(bundle + '.map', function simulate() {
        for (let i = 0; i < days; i++) step(finalWorld)
      })
      // Keep heap sampling entirely outside both CPU measurements.
      breakdown.lateHeapDays = 360
      breakdown.allocations = await allocations(bundle + '.map', () => {
        for (let i = 0; i < breakdown.lateHeapDays; i++) step(finalWorld)
      })
      process.send(breakdown)
      return
    }
    // Both sides create and calibrate the world with the ordinary monthly
    // engine. The experiment controls the daily settlement loop only.
    sim.useDailyUtilities?.()
    const world = createWorld(seed)
    const firstDay = world.day
    const shifts = daily && sim.useDailyUtilities(sim.createEngine(bytes, undefined, 'live').world.utilities)
    // Calibration hands some rehearsal arrays to the starting world.
    // Start sharing only after this handoff has finished.
    if (mode) {
      globalThis.__closes.length = 0
      engine = sim.createEngine(
        bytes,
        mode === 'resident' ? sim.residentLedger() : undefined,
        'live',
      )
      sim.setEngine(engine)
    }
    if (diagnose) {
      // Run only after all timed pairs, in the already warm process.
      const breakdown = await profile(bundle + '.map', function simulate() {
        for (let i = 0; i < days; i++) step(world)
      })
      // A separate pass keeps allocation sampling out of both timed and CPU runs.
      const sample = createWorld(seed)
      breakdown.allocations = await allocations(bundle + '.map', () => {
        for (let i = 0; i < days; i++) step(sample)
      })
      process.send(breakdown)
      return
    }
    // Exclude world initialization. Fail if the actual timed simulation ran TS only.
    const baseline = engine?.world?.counts.slice()
    const before = engine?.production.runs
    const priorAreas = engine?.production.processed
    let peakClosingUs = 0
    let elapsed = 0,
      day = 0
    const samples = []
    const closings = statistics ? closingStats(world.day) : null
    const market = markets(worldProductivity)
    const industry = industryStats()
    const jobs = statistics && employmentStats(world, watchEmployerHires)
    function advance(end, tracker) {
      let start = process.cpuUsage()
      for (; day < end; day++) {
        const before =
          tracker && (day + 1) % 30 === 0 ? process.cpuUsage() : null
        step(world)
        if (before) {
          const cost = process.cpuUsage(before)
          peakClosingUs = Math.max(peakClosingUs, cost.user + cost.system)
        }
        if (tracker && world.accountsDay === world.day) {
          const cpu = process.cpuUsage(start)
          elapsed += cpu.user + cpu.system
          tracker.observe(world)
          market.observe(world)
          industry.observe(world)
          jobs.observe()
          start = process.cpuUsage()
        }
      }
      const { user, system } = process.cpuUsage(start)
      elapsed += user + system
    }
    if (statistics) {
      // Match simulate's sampling dates. Preserve Bench's original final day.
      for (let year = 20; year <= 200; year += 20) {
        advance(Math.ceil(year * 365.2425), closings)
        const row = snapshot(world, year, bodyNames)
        row.cpuUs = elapsed
        row.scale = {
          bases: Object.keys(world.bases).length,
          firms: Object.values(world.companies ?? {}).filter((c) => !c.closed).length,
          ships: Object.keys(world.ships).length,
        }
        row.recentMean = closings.recent()
        row.growth = closings.growth()
        row.flows = closings.flows()
        row.market = market.snapshot(world)
        row.industry = industry.snapshot()
        row.employment = jobs.snapshot()
        if (year === 200) row.allMean = closings.all()
        if (year === 200)
          row.footprint = {
            peakClosingUs,
            peakRssKiB: process.resourceUsage().maxRSS,
            worldBytes: Buffer.byteLength(JSON.stringify(world)),
            ...structure(world),
          }
        samples.push(row)
      }
    }
    advance(days)
    const production = engine && {
      calls: engine.production.runs - before,
      dailyBlocks: shifts ? shifts.blocks : undefined,
      areas: engine.production.processed - priorAreas,
      bytes: engine.memory.buffer.byteLength,
      live: baseline && Array.from(engine.world.counts, (n, i) => n - baseline[i]),
    }
    if (production && production.calls !== Math.floor(days / 30))
      throw new Error('Wasmの呼び出し回数と月次決算数が一致しません')
    if (daily && !(production?.dailyBlocks >= days))
      throw Error('日次拠点のWasm呼び出しが不足しています')
    if (world.day !== firstDay + days) throw Error('計測日数と進行日数が一致しません')
    // Older live checkouts still advance the clock in Zig.
    if (production?.live && production.live[3] !== (engine.world.advanceDay ? days : 0))
      throw Error('Wasmの日付更新の回数が一致しません')
    if (statistics || handoff) finalWorld = world
    process.send({
      samples,
      production,
      closes: globalThis.__closes,
      residency: engine?.resident?.stats,
      cpuUs: elapsed,
      bases: Object.keys(world.bases).length,
      ships: Object.keys(world.ships).length,
      hash: hash(world),
      layoutHash: hash(orderedLayout(world)),
      // Diagnose a long-run mismatch without transferring the world.
      fields: statistics
        ? Object.fromEntries(
            Object.entries(world)
              .filter(([, value]) => value !== undefined)
              .map(([key, value]) => [key, hash(value)]),
          )
        : undefined,
    })
  })
  process.send('ready')
}

async function main() {
  const { values } = parseArgs({
    options: {
      base: { type: 'string' },
      head: { type: 'string', default: '.' },
      seeds: { type: 'string', default: '2026,0,1,3' },
      years: { type: 'string', default: '10' },
      output: { type: 'string' },
      rounds: { type: 'string', default: '3' },
      resident: { type: 'boolean', default: false },
      wasm: { type: 'boolean', default: false },
      'base-wasm': { type: 'boolean', default: false },
      handoff: { type: 'boolean', default: false },
      'daily-wasm': { type: 'boolean', default: false },
      together: { type: 'boolean', default: false },
    },
  })
  if (!values.base) throw new Error('--base に比較元のフォルダを指定')
  const seeds = values.seeds.split(',').map((s) => (s.trim() ? Number(s) : NaN))
  const years = Number(values.years)
  const rounds = Number(values.rounds)
  if (
    new Set(seeds).size !== seeds.length ||
    !seeds.every((n) => Number.isInteger(n) && n >= 0 && n <= 4294967295)
  )
    throw new Error('--seeds は重複のない0〜4294967295の整数で指定')
  if (!(years > 0) || !Number.isInteger(rounds) || rounds < 1)
    throw new Error('--years は正の数、--rounds は1以上の整数で指定')
  const days = Math.round(years * 365.25)

  if (values.resident) {
    if (rounds !== 1 || !values.together || seeds.length !== 1 || years !== 200)
      throw new Error('常駐Benchは200年・1シード・同時1回で実行してください')
    values.wasm = true
  }
  if (values.wasm && years !== 50 && years !== 200)
    throw new Error('--wasm は50年・200年比較用です')
  if (values['base-wasm'] && !(values.wasm && years === 50))
    throw new Error('--base-wasm は50年で --wasm と併用してください')
  const daily = values['daily-wasm']
  if (daily && (!values['base-wasm'] || values.resident || rounds !== 1 || !values.together))
    throw Error('--daily-wasm は両側とも月次Zigの50年同時比較専用です')
  if (values.handoff && (!values.wasm || values.resident || seeds.length !== 1 || rounds !== 1))
    throw Error('--handoff は通常の --wasm の1シード1回の比較専用です')
  const wasm = values.wasm && resolve(values.head, 'src/wasm/economy.wasm')
  const baseFile = values['base-wasm'] && resolve(values.base, 'src/wasm/economy.wasm')
  const label = async file => file
    ? (values.resident ? 'Zig/Wasm resident sha256=' : 'Zig/Wasm 月次生産・地域内決済 sha256=') + createHash('sha256').update(await readFile(file)).digest('hex')
    : 'TypeScript'
  const implementation = (daily ? 'Zig/Wasm 日次拠点 + ' : '') + await label(wasm)
  const baseline = values.resident ? implementation : await label(baseFile)
  console.log(values.resident ? '同じWasmで通常転記 → 常駐 ' + implementation : '比較元 ' + baseline + ' → 変更後 ' + implementation)
  const warmup = Math.min(days, 1096)
  const root = fileURLToPath(new URL('..', import.meta.url))
  const out = await mkdtemp(join(root, 'node_modules/.bench-'))
  const children = new Set()
  try {
    const experiment = daily && (await import('./bench-handoff.mjs')).dailySwitch
    const bundles = [
      await bundleStep(resolve(values.base), join(out, 'base'), !!baseFile || values.resident, experiment ? experiment() : values.resident && residentProbe()),
      await bundleStep(resolve(values.head), join(out, 'head'), values.wasm, experiment ? experiment() : values.resident && residentProbe()),
    ]
    const rows = seeds.map((seed) => ({ seed, pairs: [] }))
    const profiles = []
    for (let i = 0; i < rounds; i++) {
      // 同じ計算でもプロセスごとに速さの癖が違う。使い回すと全部の回が
      // 同じ向きにずれるので、往復ごとに作り直す。
      const pair = []
      for (const [side, bundle] of bundles.entries()) {
        // 最適化とメモリの回収を裏のスレッドで行うと、そのCPU時間が毎回変わる。
        const file = side ? wasm : baseFile
        const args = values.resident
          ? [bundle, wasm, side ? 'resident' : 'control']
          : file ? [bundle, file] : [bundle]
        const child = fork(fileURLToPath(import.meta.url), args, {
          execArgv: ['--single-threaded'],
        })
        children.add(child)
        await reply(child)
        pair.push(child)
      }
      const run = (side, seed, length = days) => {
        const result = reply(pair[side])
        pair[side].send({
          seed,
          days: length,
          daily: daily && side === 1,
          handoff: values.handoff && side === (daily ? 0 : 1),
          statistics: years === 200 && length === days && i === 0,
        })
        return result
      }
      // 最適化が効く前の遅い1回を、測定に含めない。
      if (!values.together)
        for (const side of [0, 1])
          await run(side, seeds[0], warmup)

      for (const [j, row] of rows.entries()) {
        const result = []
        if (values.together)
          result.push(
            ...(await Promise.all([run(0, row.seed), run(1, row.seed)])),
          )
        else
          for (const side of (i + j) % 2 ? [1, 0] : [0, 1])
            result[side] = await run(side, row.seed)
        row.pairs.push(result)
        console.error(
          `seed ${row.seed} ${i + 1}/${rounds} ${percent(result[1].cpuUs / result[0].cpuUs)}`,
        )
      }
      if (values.handoff) {
        // Begin with the monthly-Zig world with TS days, even in the
        // daily experiment. Run after the final timed pair in a fresh bundle.
        const child = pair[daily ? 0 : 1]
        const response = reply(child)
        child.send({ diagnose: 'handoff', handoff: { root: resolve(values.head), out: join(out, 'handoff') } })
        rows[0].handoff = await response
      }
      if ((years === 10 && i === rounds - 1) ||
          (!values.resident && years === 200 && rounds === 1 && rows.length === 1)) {
        for (const child of pair) {
          const response = reply(child)
          child.send(years === 200
            ? { days: 1800, diagnose: 'late' }
            : { seed: seeds[0], days, diagnose: true })
          profiles.push(await response)
        }
      }
      for (const child of pair) {
        child.kill()
        children.delete(child)
      }
    }
    const revisions = { base: revision(values.base), head: revision(values.head) }
    console.log(report(rows, { years, rounds, together: values.together }))
    for (const line of revisionReport(revisions)) console.log(line)
    if (profiles.length) console.log(profileReport(seeds[0], ...profiles))
    if (years === 10 && !values.together)
      console.log(deoptReport(seeds, bundles, warmup, days))
    if (years === 50 || years === 200) {
      for (const { seed, pairs } of rows) {
        const [a, b] = pairs[0]
        if (years !== 200 || a.hash === b.hash) continue
        const keys = new Set([...Object.keys(a.fields), ...Object.keys(b.fields)])
        const changed = [...keys].filter((k) => a.fields[k] !== b.fields[k])
        console.log(
          `\nシード ${seed} の最終JSONの差（World直下）　${changed.join('、') || 'キー順のみ'}`,
        )
      }
      const stats = rows.map((row) => ({
        ...statisticsRecord(row, days),
        revisions,
        handoff: row.handoff,
        baseProduction: row.pairs[0][0].production,
        production: row.pairs[0][1].production,
        resident: values.resident ? residentReport(row.seed, row.pairs[0]) : undefined,
        implementation: { base: baseline, head: implementation },
      }))
      for (const { seed, base, head, production, baseProduction } of stats) {
        if (baseProduction)
          console.log(`比較元のWasm月次生産 シード ${seed} 呼び出し ${baseProduction.calls} 回、延べ ${baseProduction.areas} 地域`)
        if (production)
          console.log(
            `Wasm月次生産 シード ${seed} 呼び出し ${production.calls} 回、延べ ${production.areas} 地域、線形メモリ ${production.bytes} bytes`,
          )
        if (daily) console.log(`変更後のWasm日次拠点 シード ${seed} 呼び出し ${production.dailyBlocks} 回`)
        if (years === 50) continue
        console.log(
          '\n' +
            footprintReport(seed, base.at(-1).footprint, head.at(-1).footprint),
        )
        console.log('\n' + statisticsReport(seed, base, head))
      }
      if (values.handoff) {
        const { handoffReport } = await import('./bench-handoff.mjs')
        console.log('\n' + handoffReport(stats[0].seed, stats[0].handoff))
      }
      if (values.output)
        await writeFile(values.output, JSON.stringify(stats, null, 2))
    }
  } finally {
    for (const child of children) child.kill()
    await rm(out, { recursive: true, force: true })
  }
}

async function reply(child) {
  const stop = new AbortController()
  const { signal } = stop
  try {
    return await Promise.race([
      once(child, 'message', { signal }).then(([message]) => message),
      once(child, 'exit', { signal }).then(([code]) => {
        throw new Error('計算のプロセスが終了した（終了コード ' + code + '）')
      }),
    ])
  } finally {
    stop.abort()
  }
}

async function bundleStep(dir, outDir, wasm = false, probe = false) {
  const { build } = await import('vite')
  await build({
    root: dir,
    plugins: probe ? [probe] : [],
    configFile: false,
    logLevel: 'error',
    publicDir: false,
    build: {
      ssr: wasm ? 'src/wasm/bench.ts' : 'src/sim/index.ts',
      sourcemap: 'hidden',
      outDir,
      rollupOptions: { output: { entryFileNames: 'sim.mjs' } },
    },
  })
  return join(outDir, 'sim.mjs')
}

function median(list) {
  const sorted = [...list].sort((a, b) => a - b)
  const middle = sorted.length >> 1
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2
}

function report(rows, { years, rounds, together }) {
  const seconds = (list) =>
    (median(list.map((r) => r.cpuUs)) / 1e6).toFixed(years === 200 ? 6 : 2)
  const change = (a, b) => (a === b ? `${a}` : `${a} → ${b}`)
  const medians = []
  const lines = rows.map(({ seed, pairs }) => {
    const ratios = pairs.map(([a, b]) => b.cpuUs / a.cpuUs)
    const ratio = median(ratios)
    medians.push(ratio)
    const [a, b] = pairs[0]
    return `| ${[
      seed,
      seconds(pairs.map((p) => p[0])),
      seconds(pairs.map((p) => p[1])),
      `**${percent(ratio)}**`,
      `${percent(Math.min(...ratios))}〜${percent(Math.max(...ratios))}`,
      change(a.bases, b.bases),
      change(a.ships, b.ships),
      historyLabel(pairs),
    ].join(' | ')} |`
  })
  const mean = geometricMean(medians)
  return [
    `### ${years}年の計算時間: ${percent(mean)}`,
    '',
    '| シード | 比較元（秒） | 変更後（秒） | 差 | 各回の差の範囲 | 拠点数 | 船数 | 歴史 |',
    '|---|---:|---:|---:|---:|---:|---:|---|',
    ...lines,
    '',
    `CPU時間、${together ? '両版を同時に' : '両版を交互に'}${rounds}回ずつ。` +
      'プラスは変更後が遅い。秒と差は中央値、見出しはシードごとの差の幾何平均。',
    '',
    `${cpus()[0]?.model.trim()}（${cpus().length}コア）、Node.js ${process.version}`,
  ].join('\n')
}
