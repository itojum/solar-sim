import { closingPlugin, closingProfile, closingReport } from './bench-closings.mjs'
import { departureOverlap, overlapReport } from './bench-overlap.mjs'
import { benchPlugin, readSave, restore, scanCounts, scanReport } from './bench-save.mjs'
import { summarize } from './bench-repeat.mjs'
import { environment, records } from './bench-pairs.mjs'
import { conditions, configureMemory, schedule } from './bench-conditions.mjs'
import { execFileSync } from 'node:child_process'
import { measureMonthly } from './monthly-bench.mjs'
import { residentProbe, residentReport } from './resident-bench.mjs'
import { geometricMean, historyLabel, percent } from './bench-summary.mjs'
import { companyOutcomes, employmentStats } from './employment-stats.mjs'
import { industryStats } from './industry-stats.mjs'
import { structure, footprintReport } from './bench-footprint.mjs'
import { orderedLayout } from './bench-layout.mjs'
import { deoptReport } from './deopt.mjs'
import { allocations, profile } from './profile.mjs'
import { markets } from './market-stats.mjs'
// 2つの版の計算時間を同じマシンで比べ、結果をMarkdownで標準出力に書く。
// 使い方と読み方は docs/testing/verification.md を参照。
import {
  closingStats,
  snapshot,
  statisticsRecord,
  statisticsReport,
  profileReport,
} from './bench-stats.mjs'
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { fork } from 'node:child_process'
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

// メモリの状態が混ざらないよう、版ごとに別のプロセスで計算する。
async function measure(bundle) {
  if (process.argv[6]) configureMemory(process.argv[6])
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
  const route = process.argv[5]
  function progression(world, controller = engine ? null : new sim.Monthly(), day = 0) {
    const run = () => step(world)
    return controller ? () => controller.advance(day++ % 30, run) : run
  }
  let lateStep
  process.on('message', async ({ seed, days, statistics, diagnose, input, warmDays, scans, outcomes }) => {
    if (diagnose === 'late') {
      // Both final hashes and timings have reached the parent. Advance the
      // actual warm world without a save/load or a second 200-year run.
      const breakdown = await profile(bundle + '.map', function simulate() {
        for (let i = 0; i < days; i++) lateStep()
      })
      // Keep heap sampling entirely outside both CPU measurements.
      breakdown.lateHeapDays = 360
      breakdown.allocations = await allocations(bundle + '.map', () => {
        for (let i = 0; i < breakdown.lateHeapDays; i++) lateStep()
      })
      process.send(breakdown)
      return
    }
    if (scans) {
      globalThis.__benchScans = scanCounts()
      globalThis.__benchClosing = undefined
    }
    const world = input ? restore(sim, await readSave(input.path, input.sha256)) : createWorld(seed)
    const startDay = world.day
    const offset = input ? (world.day - sim.START_DAY + warmDays) % 30 : 0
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
      const advance = progression(world)
      // Run only after all timed pairs, in the already warm process.
      const breakdown = await profile(bundle + '.map', function simulate() {
        for (let i = 0; i < days; i++) advance()
      })
      // A separate pass keeps allocation sampling out of both timed and CPU runs.
      const sample = progression(createWorld(seed))
      breakdown.allocations = await allocations(bundle + '.map', () => {
        for (let i = 0; i < days; i++) sample()
      })
      process.send(breakdown)
      return
    }
    // Exclude world initialization. Fail if the actual timed simulation ran TS only.
    const baseline = engine?.world?.counts.slice()
    const before = engine?.production.runs
    const priorAreas = engine?.production.processed
    const saved = () => engine ? world : sim.exportWorld(world)
    const samples = []
    const closings = statistics ? closingStats(world.day) : null
    const market = markets(worldProductivity)
    const industry = industryStats()
    const jobs = statistics && employmentStats(world, watchEmployerHires, sim.staffAt)
    let year = 20
    const observe = statistics && {
      next: Math.ceil(year * 365.2425),
      closing() {
        closings.observe(world)
        market.observe(world)
        industry.observe(world)
        jobs.observe()
      },
      sample(elapsed, peakClosingUs) {
        const view = saved()
        const row = snapshot(view, year, bodyNames)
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
            worldBytes: Buffer.byteLength(JSON.stringify(view)),
            ...structure(view),
          }
        samples.push(row)
        year += 20
        this.next = Math.ceil(year * 365.2425)
      },
    }
    const overlap = scans ? departureOverlap() : undefined
    const timing = await measureMonthly(sim, bundle, world, days, route, observe,
      (controller) => { lateStep = progression(world, controller, days) },
      { offset, warmDays, afterDay: overlap?.observe, reset: scans ? () => {
        globalThis.__benchScans = scanCounts()
        globalThis.__benchClosing = closingProfile()
      } : undefined })
    const phaseTimes = globalThis.__benchClosing?.result(timing.economy.length, days)
    if (scans) globalThis.__benchClosing = undefined
    const production = engine && {
      calls: engine.production.runs - before,
      areas: engine.production.processed - priorAreas,
      bytes: engine.memory.buffer.byteLength,
      live: baseline && Array.from(engine.world.counts, (n, i) => n - baseline[i]),
    }
    if (production && production.calls !== Math.floor(days / 30))
      throw new Error('Wasmの呼び出し回数と月次決算数が一致しません')
    if (production?.live && production.live[3] !== days)
      throw Error('Wasmの日次進行と計測日数が一致しません')
    const snapshotWorld = saved()
    process.send({
      samples,
      outcomes: outcomes ? companyOutcomes(world, startDay) : undefined,
      production,
      closes: globalThis.__closes,
      residency: engine?.resident?.stats,
      peakRssKiB: process.resourceUsage().maxRSS,
      single: sim.single,
      ...timing,
      offset,
      closings: phaseTimes,
      overlap: overlap?.result(world.day),
      scans: scans ? globalThis.__benchScans : undefined,
      bases: Object.keys(world.bases).length,
      ships: Object.keys(world.ships).length,
      hash: hash(snapshotWorld),
      layoutHash: hash(orderedLayout(snapshotWorld)),
      // Diagnose a long-run mismatch without transferring the world.
      fields: statistics
        ? Object.fromEntries(
            Object.entries(snapshotWorld)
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
      seeds: { type: 'string' },
      from: { type: 'string' },
      scans: { type: 'boolean' },
      days: { type: 'string' },
      'warmup-days': { type: 'string' },
      years: { type: 'string' },
      pairs: { type: 'string' },
      aa: { type: 'boolean' },
      output: { type: 'string' },
      rounds: { type: 'string', default: '4' },
      mode: { type: 'string' },
      'allow-changes': { type: 'boolean', default: false },
      resident: { type: 'boolean', default: false },
      wasm: { type: 'boolean', default: false },
      together: { type: 'boolean', default: false },
    },
  })
  if (!values.base) throw new Error('--base に比較元のフォルダを指定')
  const resume = values.from !== undefined
  if (resume && (values.seeds !== undefined || values.together || values.wasm || values.resident))
    throw Error('--from はTS交互比較専用で --seeds と併用できません')
  if (!resume && (values.days !== undefined || values['warmup-days'] !== undefined))
    throw Error('--days と --warmup-days は --from 専用です')
  if (values.days !== undefined && values.years !== undefined) throw Error('--days と --years は併用できません')
  if (values.scans && (values.wasm || values.resident)) throw Error('--scans はTS専用です')
  const input = resume ? { path: values.from, ...(await readSave(values.from)).info } : undefined
  const seeds = input ? [input.seed] : (values.seeds ?? '2026,0,1,3').split(',').map((s) => (s.trim() ? Number(s) : NaN))
  const years = values.days !== undefined ? Number(values.days) / 365.25 : Number(values.years ?? (resume ? 1 : 10))
  const rounds = Number(values.rounds)
  if (
    new Set(seeds).size !== seeds.length ||
    !seeds.every((n) => Number.isInteger(n) && n >= 0 && n <= 4294967295)
  )
    throw new Error('--seeds は重複のない0〜4294967295の整数で指定')
  if (!(years > 0) || !Number.isInteger(rounds) || rounds < 1)
    throw new Error('--years は正の数、--rounds は1以上の整数で指定')
  const days = Math.round(years * 365.25)

  if (values.scans && years > 10) throw Error('--scans は10年以内のTS比較用です')
  if (resume && (!Number.isSafeInteger(days) || days < 60 || years > 10 ||
      (values.days !== undefined && !Number.isInteger(Number(values.days)))))
    throw Error('再開時は60日以上10年以内の日数を整数で指定')
  const zig = values.wasm || values.resident
  const mode = values.mode ?? (zig ? 'wasm' : 'worker')
  if (zig && values.mode) throw Error('Wasm実験とTS比較は分けてください')
  const memory = zig ? ['', ''] : conditions(mode)
  const route = mode === 'worker-copy' || mode === 'memory' ? 'worker' : mode
  const modes = mode === 'parallel' ? ['sync', 'worker'] : [route, route]
  if (zig && !values.resident) modes[0] = 'sync'
  const diagnostics = !resume && !values.scans && (mode === 'sync' || zig)
  const allowChanges = values['allow-changes']
  if (allowChanges && mode !== 'worker' && mode !== 'sync')
    throw Error('--allow-changes はworkerとsync専用です')
  const longMonthly = !zig && (years === 200 || (years === 50 && mode === 'worker' && !allowChanges)) &&
    values.together && rounds === 1 && seeds.length === 1
  if (!zig && !longMonthly && (values.together || years > 10 || days < 60))
    throw Error('月次比較は60日以上10年以内の交互比較、長期は50年（経済一致のworker）・200年で1シード同時1回です')
  if ((mode === 'parallel' || mode === 'memory') && resolve(values.base) !== resolve(values.head)) {
    const revision = dir => execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' })
    if (revision(values.base) !== revision(values.head))
      throw Error('方式の比較には同じコミットを指定してください')
  }
  if (values.resident) {
    if (rounds !== 1 || !values.together || seeds.length !== 1 || years !== 200)
      throw new Error('常駐Benchは200年・1シード・同時1回で実行してください')
    values.wasm = true
  }
  if (values.wasm && years !== 200) throw new Error('--wasm は200年比較用です')
  const wasm = values.wasm && resolve(values.head, 'src/wasm/economy.wasm')
  const implementation = wasm
    ? (values.resident ? 'Zig/Wasm resident sha256=' : 'Zig/Wasm 月次生産・地域内決済 sha256=') + createHash('sha256').update(await readFile(wasm)).digest('hex')
    : 'TS・SoA同期'
  const names = { sync: 'TS・SoA同期', worker: 'TS・SoA非同期月次Worker', wasm: implementation }
  console.log(values.resident ? '同じWasmで通常転記 → 常駐 ' + implementation
    : '比較元 ' + names[modes[0]] + ' → 変更後 ' + names[modes[1]])
  if (!zig) {
    console.log('メモリ条件（比較元 → 変更後） ' + memory.join(' → '))
    console.log('shared はSharedArrayBuffer、copy はArrayBuffer。月次の入力・決算ページを実測時に検査。')
  }
  const warmup = resume ? Number(values['warmup-days'] ?? 90) : Math.min(days, 1096)
  if (!Number.isSafeInteger(warmup) || warmup < 0) throw Error('暖機は0以上の整数日で指定')
  if (input) {
    if (values.output) throw Error('再開時の結果は --pairs で指定してください')
    if (values.pairs && resolve(values.pairs) === resolve(input.path))
      throw Error('入力セーブには出力できません')
    console.log('再開', input.sha256, '保存日', input.day, '暖機', warmup, '日、計測', days, '日')
  }
  if (values.scans) console.log('走査件数の診断中。時間は参考値です')
  const root = fileURLToPath(new URL('..', import.meta.url))
  if (values.aa && (!values.pairs || allowChanges || mode !== 'worker'))
    throw Error('A/Aは経済一致必須のworkerで--pairsと併用')
  if (values.pairs && values.output && resolve(values.pairs) === resolve(values.output))
    throw Error('--pairs と --output には別の保存先を指定')
  if (values.pairs && zig) throw Error('--pairs はTS比較専用')
  const env = values.pairs && environment(values.base, values.head, root)
  if (values.aa && env.revisions[0] !== env.revisions[1]) throw Error('A/Aは同一SHA専用')
  const out = await mkdtemp(join(root, 'node_modules/.bench-'))
  const children = new Set()
  try {
    const plugins = () => values.scans
      ? [benchPlugin(resume, true), closingPlugin()]
      : resume ? [benchPlugin(true, false)] : []
    const bundles = [
      await bundleStep(resolve(values.base), join(out, 'base'), values.resident, values.resident, plugins()),
      await bundleStep(resolve(values.head), join(out, 'head'), values.wasm, values.resident, plugins()),
    ]
    const rows = seeds.map((seed) => ({ seed, pairs: [] }))
    const profiles = []
    for (let i = 0; i < rounds; i++) {
      // 同じ計算でもプロセスごとに速さの癖が違う。使い回すと全部の回が
      // 同じ向きにずれるので、往復ごとに作り直す。
      const pair = []
      for (const [side, bundle] of bundles.entries()) {
        // 最適化とメモリの回収を裏のスレッドで行うと、そのCPU時間が毎回変わる。
        const args = [bundle, modes[side] === 'wasm' ? wasm : '',
          values.resident ? (side ? 'resident' : 'control') : '', modes[side], memory[side]]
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
          input, warmDays: resume ? warmup : 0, scans: values.scans,
          outcomes: longMonthly && allowChanges,
          statistics: diagnostics && years === 200 && length === days && i === 0,
        })
        return result
      }
      // 最適化が効く前の遅い1回を、測定に含めない。
      const order = schedule(rows, i)
      if (!values.together && !resume) {
        const first = order[0].row.seed
        console.log('試行 ' + (i + 1) + ' 暖機 ' + first + '（' + warmup + '日） 計測順 ' +
          order.map(({ row, sides }) => row.seed + (sides[0] ? ' BA' : ' AB')).join(' / '))
        for (const side of order[0].sides) await run(side, first, warmup)
      }

      for (const { row, sides } of order) {
        const result = []
        if (values.together)
          result.push(
            ...(await Promise.all([run(0, row.seed), run(1, row.seed)])),
          )
        else
          for (const side of sides)
            result[side] = await run(side, row.seed)
        row.pairs.push(result)
        if (values.scans) {
          console.log(scanReport(row.seed, i + 1, result))
          console.log(closingReport(row.seed, i + 1, result))
          console.log(overlapReport(row.seed, i + 1, result))
        }
        console.error(
          `seed ${row.seed} ${i + 1}/${rounds} ${percent(result[1].cpuUs / result[0].cpuUs)}`,
        )
      }
      if ((diagnostics && years === 10 && i === rounds - 1) ||
          (diagnostics && !values.resident && years === 200 && rounds === 1 && rows.length === 1)) {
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
    if (values.pairs) {
      const data = records(rows, { rounds, days, years, mode, warmup, allowChanges,
        aa: !!values.aa, together: !!values.together,
        ...(input && { save: { sha256: input.sha256, day: input.day, offset: rows[0].pairs[0][0].offset } }),
        ...(values.scans && { scans: true }) }, env)
      await writeFile(values.pairs, JSON.stringify(data, null, 2))
      console.log(summarize([data]))
    }
    console.log(report(rows, { years, duration: resume ? days + '日' : undefined, rounds, together: values.together }))
    if (profiles.length) console.log(profileReport(seeds[0], ...profiles))
    if (!zig) {
      for (const [field, label] of [['wallUs', '経過時間'], ['progressUs', '進行スレッドCPU時間']])
        console.log(report(rows, { years, duration: resume ? days + '日' : undefined, rounds, field, label }))
      console.log('\n### 月次処理の稼働状況（シード別、全計測回の合計）\n')
      console.log('| シード | 版 | 方式 | メモリ | 検査済み送信 | 送信 | 計測内の返信 | 月末に利用可能 | 未着等で同期 | 再利用支店行 |')
      console.log('|---|---|---|---|---:|---:|---:|---:|---:|---:|')
      for (const { seed, pairs } of rows) {
        for (const [side, route] of modes.entries()) {
          const totals = ['verified', 'sent', 'replies', 'ready', 'missed', 'reused'].map(key =>
            pairs.reduce((sum, pair) => sum + pair[side][key], 0))
          console.log('| ' + [seed, side ? '変更後' : '比較元', names[route], memory[side], ...totals].join(' | ') + ' |')
        }
      }
      for (const { seed, pairs } of rows) {
        let differences = 0
        for (const [index, [a, b]] of pairs.entries()) {
          const periods = Math.floor((days + a.offset) / 30)
          if (a.economy.length !== periods || b.economy.length !== periods)
            throw Error('月別指標の採取漏れ seed=' + seed)
          const first = a.economy.findIndex((r, j) => hash(r) !== hash(b.economy[j]))
          if (first !== -1 || a.hash !== b.hash) {
            const message = 'シード ' + seed + ' 試行 ' + (index + 1) +
              (first === -1 ? ' 月別8指標一致' : ' 月別8指標の初回差異 ' + (first + 1) + '期') +
              (a.hash === b.hash ? ' 最終世界一致' : ' 最終世界不一致')
            if (!allowChanges) throw Error(message)
            console.log(message)
            differences++
          }
        }
        const [a, b] = pairs[0]
        console.log('シード ' + seed + ' 月別8指標 ' + a.economy.length + '期と最終世界が一致した試行 ' + (rounds - differences) + '/' + rounds)
        if (allowChanges) {
          // The sampled series is deterministic. Report one trial per seed,
          // after timing, so a difference has a magnitude as well as a date.
          const means = (series) => Object.fromEntries(Object.keys(series[0]).map(key =>
            [key, series.reduce((sum, row) => sum + row[key], 0) / series.length]))
          console.log('シード ' + seed + ' 月平均 ' + JSON.stringify([means(a.economy), means(b.economy)]))
        }
        if (a.outcomes && b.outcomes)
          console.log('シード ' + seed + ' 企業の存続 ' + JSON.stringify([a.outcomes, b.outcomes]))
        if (longMonthly) console.log('最大RSS (KiB) ' + a.peakRssKiB + ' → ' + b.peakRssKiB)
      }
      if (!diagnostics) return
    }
    if (years === 10 && !values.together) {
      configureMemory(memory[0])
      console.log(deoptReport(seeds, bundles, warmup, days))
      const { groundReport } = await import('./ground-probe.mjs')
      await groundReport((side, plugin) => bundleStep(
        resolve(values[side]), join(out, 'probe-' + side), false, false, [plugin],
      ), seeds[0], days)
    }
    if (years === 200) {
      for (const { seed, pairs } of rows) {
        const [a, b] = pairs[0]
        if (a.hash === b.hash) continue
        const keys = new Set([...Object.keys(a.fields), ...Object.keys(b.fields)])
        const changed = [...keys].filter((k) => a.fields[k] !== b.fields[k])
        console.log(
          `\nシード ${seed} の最終JSONの差（World直下）　${changed.join('、') || 'キー順のみ'}`,
        )
      }
      const stats = rows.map((row) => ({
        ...statisticsRecord(row, days),
        production: row.pairs[0][1].production,
        resident: values.resident ? residentReport(row.seed, row.pairs[0]) : undefined,
        implementation: { base: values.resident ? implementation : 'TS・SoA同期', head: implementation },
      }))
      for (const { seed, base, head, production } of stats) {
        if (production)
          console.log(
            `Wasm月次生産 シード ${seed} 呼び出し ${production.calls} 回、延べ ${production.areas} 地域、線形メモリ ${production.bytes} bytes`,
          )
        console.log(
          '\n' +
            footprintReport(seed, base.at(-1).footprint, head.at(-1).footprint),
        )
        console.log('\n' + statisticsReport(seed, base, head))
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

async function bundleStep(dir, outDir, wasm = false, probe = false, plugins = []) {
  const { build } = await import('vite')
  const entry = wasm ? 'src/wasm/bench.ts' : 'src/worker/monthlyBench.ts'
  if (!wasm && !existsSync(join(dir, entry))) {
    // Revisions before the monthly worker have no bench entry. Run their
    // daily step as it was, on one thread.
    const single = `
export * from '/src/sim/index.ts'
export const exportWorld = (world) => world
export const single = true
export class Monthly {
  advance(_, run) { run() }
  stop() {}
}`
    console.log('月次Workerのない版のため、1スレッドの日次進行で測る: ' + dir)
    plugins = [...plugins, {
      name: 'single',
      resolveId: (id) => id.endsWith(entry) ? '\0single' : undefined,
      load: (id) => id === '\0single' ? single : undefined,
    }]
  }
  await build({
    root: dir,
    plugins: probe ? [residentProbe()] : plugins,
    configFile: false,
    logLevel: 'error',
    publicDir: false,
    build: {
      ssr: entry,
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

function report(rows, { years, duration = years + '年', rounds, together, field = 'cpuUs', label = 'CPU時間' }) {
  const seconds = (list) =>
    (median(list.map((r) => r[field])) / 1e6).toFixed(years === 200 ? 6 : 2)
  const change = (a, b) => (a === b ? `${a}` : `${a} → ${b}`)
  const medians = []
  const lines = rows.map(({ seed, pairs }) => {
    const ratios = pairs.map(([a, b]) => b[field] / a[field])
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
    `### ${duration}の${field === 'cpuUs' ? '計算時間' : label}: ${percent(mean)}`,
    '',
    '| シード | 比較元（秒） | 変更後（秒） | 差 | 各回の差の範囲 | 拠点数 | 船数 | 歴史 |',
    '|---|---:|---:|---:|---:|---:|---:|---|',
    ...lines,
    '',
    `${label}、${together ? '両版を同時に' : '両版を交互に'}${rounds}回ずつ。` +
      'プラスは変更後が遅い。秒と差は中央値、見出しはシードごとの差の幾何平均。',
    '',
    `${cpus()[0]?.model.trim()}（${cpus().length}コア）、Node.js ${process.version}`,
  ].join('\n')
}
