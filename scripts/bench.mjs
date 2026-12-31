import { execFileSync } from 'node:child_process'
import { measureMonthly } from './monthly-bench.mjs'
import { residentProbe, residentReport } from './resident-bench.mjs'
import { geometricMean, historyLabel, percent } from './bench-summary.mjs'
import { employmentStats } from './employment-stats.mjs'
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
  process.on('message', async ({ seed, days, statistics, diagnose }) => {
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
    const world = createWorld(seed)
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
    const monthly = process.argv[5]
    const timing = monthly
      ? await measureMonthly(sim, bundle, world, days, monthly, process.argv[6] === 'compare')
      : undefined
    if (!monthly) advance(days)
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
    if (statistics) finalWorld = world
    const snapshotWorld = monthly && sim.exportWorld ? sim.exportWorld(world) : world
    process.send({
      samples,
      production,
      closes: globalThis.__closes,
      residency: engine?.resident?.stats,
      cpuUs: elapsed,
      peakRssKiB: process.resourceUsage().maxRSS,
      ...timing,
      bases: Object.keys(world.bases).length,
      ships: Object.keys(world.ships).length,
      hash: hash(snapshotWorld),
      layoutHash: hash(orderedLayout(snapshotWorld)),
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
      mode: { type: 'string' },
      'allow-changes': { type: 'boolean', default: false },
      'soa-pair': { type: 'boolean', default: false },
      soa: { type: 'boolean', default: false },
      monthly: { type: 'boolean', default: false },
      resident: { type: 'boolean', default: false },
      wasm: { type: 'boolean', default: false },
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

  const zig = values.wasm || values.resident
  const selected = [values.mode, values['soa-pair'] && 'paired', values.soa && 'legacy-three',
    values.monthly && 'legacy-worker'].filter(Boolean)
  const mode = selected[0] ?? (zig ? 'direct' : 'worker')
  const routes = {
    worker: ['worker', 'worker'],
    sync: ['soa', 'soa'],
    parallel: ['soa', 'worker'],
    paired: ['soa', 'soa', 'worker', 'worker'],
    'legacy-three': ['sync', 'soa', 'worker'],
    'legacy-worker': ['sync', 'worker'],
    direct: [],
  }
  if (!Object.hasOwn(routes, mode) || selected.length > 1 || (zig && mode !== 'direct'))
    throw Error('比較方式は1つだけ指定してください')
  const allowChanges = values['allow-changes']
  if (allowChanges && mode !== 'worker' && mode !== 'sync')
    throw Error('--allow-changes はworkerとsync専用です')
  const modes = routes[mode]
  const paired = mode === 'paired'
  const multiple = modes.length > 2
  const monthly = modes.length > 0
  const longMonthly = monthly && !multiple && years === 200 &&
    values.together && rounds === 1 && seeds.length === 1
  if (monthly && !longMonthly && (values.together || years > 10 || days < 60))
    throw Error('月次比較は60日以上10年以内の交互比較、2方式のみ200年1シード同時1回も可能です')
  if (mode === 'parallel' && resolve(values.base) !== resolve(values.head)) {
    const revision = dir => execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' })
    if (revision(values.base) !== revision(values.head))
      throw Error('並列化の比較には同じコミットを指定してください')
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
    : 'TS直接進行'
  const names = { sync: 'TS直接進行', soa: 'TS・SoA同期', worker: 'TS・SoA非同期月次Worker' }
  console.log(paired ? '両版のTS・SoA同期と非同期月次Workerを比較'
    : monthly ? '比較元 ' + names[modes[0]] + ' → 変更後 ' + modes.slice(1).map(m => names[m]).join(' / ')
    : values.resident ? '同じWasmで通常転記 → 常駐 ' + implementation : '比較元 TS直接進行 → 変更後 ' + implementation)
  const warmup = Math.min(days, 1096)
  const root = fileURLToPath(new URL('..', import.meta.url))
  const out = await mkdtemp(join(root, 'node_modules/.bench-'))
  const children = new Set()
  try {
    const bundles = [
      await bundleStep(resolve(values.base), join(out, 'base'), values.resident, values.resident, monthly && modes[0] !== 'sync'),
      await bundleStep(resolve(values.head), join(out, 'head'), values.wasm, values.resident, monthly),
    ]
    if (paired) bundles.push(...bundles)
    else if (multiple) bundles.push(bundles[1])
    const rows = seeds.map((seed) => ({ seed, pairs: [] }))
    const profiles = []
    for (let i = 0; i < rounds; i++) {
      // 同じ計算でもプロセスごとに速さの癖が違う。使い回すと全部の回が
      // 同じ向きにずれるので、往復ごとに作り直す。
      const pair = []
      for (const [side, bundle] of bundles.entries()) {
        // 最適化とメモリの回収を裏のスレッドで行うと、そのCPU時間が毎回変わる。
        const args = monthly
          ? [bundle, '', '', modes[side], 'compare']
          : values.resident
          ? [bundle, wasm, side ? 'resident' : 'control']
          : side === 1 && wasm ? [bundle, wasm] : [bundle]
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
          statistics: !longMonthly && years === 200 && length === days && i === 0,
        })
        return result
      }
      // 最適化が効く前の遅い1回を、測定に含めない。
      if (!values.together)
        for (const side of bundles.keys())
          await run(side, seeds[0], warmup)

      for (const [j, row] of rows.entries()) {
        const result = []
        if (values.together)
          result.push(
            ...(await Promise.all([run(0, row.seed), run(1, row.seed)])),
          )
        else if (multiple) {
          for (let k = 0; k < modes.length; k++) {
            const side = (i + j + k) % modes.length
            result[side] = await run(side, row.seed)
          }
          for (const [side, trial] of result.entries()) {
            if (!side) continue
            const ref = result[0]
            const mode = (paired && side === 2 ? '比較元' : '変更後') + modes[side]
            const context = mode + ' seed=' + row.seed + ' 未着等=' + trial.missed
            if (hash(trial.economy) !== hash(ref.economy)) {
              const first = ref.economy.findIndex((r, j) =>
                !trial.economy[j] || hash(r) !== hash(trial.economy[j]))
              throw Error(context + ' 経済指標が不一致 期=' + (first + 1))
            }
            if (trial.hash !== ref.hash) throw Error(context + ' 終了時の世界が不一致')
          }
        } else
          for (const side of (i + j) % 2 ? [1, 0] : [0, 1])
            result[side] = await run(side, row.seed)
        row.pairs.push(result)
        console.error(
          `seed ${row.seed} ${i + 1}/${rounds} ${percent(result[1].cpuUs / result[0].cpuUs)}`,
        )
      }
      if ((!monthly && years === 10 && i === rounds - 1) ||
          (!monthly && !values.resident && years === 200 && rounds === 1 && rows.length === 1)) {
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
    if (multiple) {
      console.log(soaReport(rows, years, rounds, paired))
      if (paired) {
        const { groundReport } = await import('./ground-probe.mjs')
        await groundReport((side, plugin) => bundleStep(
          resolve(values[side]), join(out, 'probe-' + side), false, false, true, [plugin],
        ), seeds[0], days)
      }
      return
    }
    console.log(report(rows, { years, rounds, together: values.together }))
    if (profiles.length) console.log(profileReport(seeds[0], ...profiles))
    if (monthly) {
      for (const [field, label] of [['wallUs', '経過時間'], ['progressUs', '進行スレッドCPU時間']])
        console.log(report(rows, { years, rounds, field, label }))
      console.log('\n### 月次処理の稼働状況（シード別、全計測回の合計）\n')
      console.log('| シード | 版 | 方式 | 送信 | 計測内の返信 | 月末に利用可能 | 未着等で同期 | 再利用行 |')
      console.log('|---|---|---|---:|---:|---:|---:|---:|')
      for (const { seed, pairs } of rows) {
        for (const [side, route] of modes.entries()) {
          const totals = ['sent', 'replies', 'ready', 'missed', 'reused'].map(key =>
            pairs.reduce((sum, pair) => sum + pair[side][key], 0))
          console.log('| ' + [seed, side ? '変更後' : '比較元', names[route], ...totals].join(' | ') + ' |')
        }
      }
      for (const { seed, pairs } of rows) {
        let differences = 0
        for (const [index, [a, b]] of pairs.entries()) {
          const periods = Math.floor(days / 30)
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
        if (longMonthly) console.log('最大RSS (KiB) ' + a.peakRssKiB + ' → ' + b.peakRssKiB)
      }
      return
    }
    if (!monthly && years === 10 && !values.together)
      console.log(deoptReport(seeds, bundles, warmup, days))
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
        implementation: { base: values.resident ? implementation : 'TypeScript', head: implementation },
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

async function bundleStep(dir, outDir, wasm = false, probe = false, monthly = false, plugins = []) {
  const { build } = await import('vite')
  await build({
    root: dir,
    plugins: probe ? [residentProbe()] : plugins,
    configFile: false,
    logLevel: 'error',
    publicDir: false,
    build: {
      ssr: monthly ? 'src/worker/monthlyBench.ts' : wasm ? 'src/wasm/bench.ts' : 'src/sim/index.ts',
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

function report(rows, { years, rounds, together, field = 'cpuUs', label = 'CPU時間' }) {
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
    `### ${years}年の${field === 'cpuUs' ? '計算時間' : label}: ${percent(mean)}`,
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

function soaReport(rows, years, rounds, paired) {
  const names = paired
    ? ['元同期', '新同期', '元非同期', '新非同期']
    : ['TS直接進行', 'SoA同期', 'SoA非同期']
  const comparisons = paired ? [[1, 0], [3, 2]] : [[1, 0], [2, 0], [2, 1]]
  const header = ['シード', ...names, ...comparisons.map(([a, b]) => names[a] + '/' + names[b])]
  const lines = [
    `### ${years}年のSoA比較`,
    '',
    '単位は秒。各方式の時間と各回の時間比は別々に中央値を取り、総合差はシード別時間比の幾何平均。マイナスは短縮。',
    '',
  ]
  for (const [field, label] of [
    ['wallUs', '経過時間'],
    ['progressUs', '進行CPU'],
    ['cpuUs', '総CPU'],
  ]) {
    lines.push(
      '#### ' + label,
      '',
      '| ' + header.join(' | ') + ' |',
      '|---|' + '---:|'.repeat(header.length - 1),
    )
    const ratios = comparisons.map(() => [])
    for (const { seed, pairs } of rows) {
      const seconds = names.map((_, i) =>
        (median(pairs.map((p) => p[i][field])) / 1e6).toFixed(3),
      )
      const diffs = comparisons.map(([to, from], i) => {
        const r = median(pairs.map((p) => p[to][field] / p[from][field]))
        ratios[i].push(r)
        return percent(r)
      })
      lines.push('| ' + [seed, ...seconds, ...diffs].join(' | ') + ' |')
    }
    lines.push(
      '| 総合 | ' + '| '.repeat(names.length) +
        ratios.map((r) => percent(geometricMean(r))).join(' | ') +
        ' |',
      '',
    )
  }
  for (const side of paired ? [2, 3] : [2]) {
    const samples = rows.flatMap((row) => row.pairs.map((p) => p[side]))
    const sum = (key) => samples.reduce((n, s) => n + s[key], 0)
    lines.push(
      `${paired ? names[side] + 'の' : ''}月次Workerは${sum('sent')}要求、計測内に${sum('replies')}返信。月末に${sum('ready')}回利用可能、未着等${sum('missed')}回、再利用${sum('reused')}行（うち支店${sum('branchesReused')}行）。`,
      `非同期の延べ支店${sum('branchRows')}行、正本への移行${sum('migrated')}行、企業単位の変更確認${sum('checks')}回。`,
    )
  }
  const periods = rows.flatMap(row => row.pairs).reduce((n, p) => n + p[0].economy.length, 0)
  lines.push(
    `各シード${rounds}回、合計${periods}期の月別8指標と各試行の終了時の世界JSONが${names.length}方式で一致。`,
    cpus()[0]?.model.trim() + ' / Node.js ' + process.version,
  )
  return lines.join('\n')
}
