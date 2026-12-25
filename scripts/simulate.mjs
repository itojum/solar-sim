// 画面を使わずに長期の歴史を計算し、統計をJSON Linesで標準出力に書く。
// 期間ごとの世界を saves/ に残し、アプリの保存画面か --from で開けるようにする。
// 使い方と出力の読み方は docs/verification.md を参照。
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import {
  Worker,
  isMainThread,
  parentPort,
  workerData,
} from 'node:worker_threads'
import { gunzipSync, gzipSync } from 'node:zlib'
import { profile } from './profile.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))
const cache = 'saves'
const timing = cache + '/timing.json'

if (isMainThread) await main()
else {
  const { entry, bundle, code, start, years, every } = workerData
  const { simulate } = await import(entry)
  let first = start
  if (typeof start === 'string') {
    const data = readFileSync(start)
    first = JSON.parse(data[0] === 0x1f ? gunzipSync(data) : data)
    if (first.version !== 3 || !first.world?.plants)
      throw new Error(start + ' は今の版で再開できないセーブ')
    if (first.code !== code)
      console.error(
        `注意: ${start} は別の版のコードで計算したセーブ。0年目から計算した歴史とは一致しない`,
      )
  }
  let mark = performance.now()
  const periods = []
  const lap = () => {
    const seconds = Math.round((performance.now() - mark) / 10) / 100
    mark = performance.now()
    return seconds
  }
  const began = mark
  const breakdown = await profile(bundle + '.map', () =>
    simulate(
      first,
      years,
      every,
      (row) => {
        // 所要時間は毎回変わるので、統計の出力とは分けて送る。
        const seconds = row.type === 'period' ? lap() : undefined
        if (seconds !== undefined) periods.push({ year: row.year, seconds })
        parentPort.postMessage({ row, seconds })
      },
      (save, year) => {
        const path = `${cache}/seed${save.world.seed}-${year}.json.gz`
        const data = JSON.stringify({ ...save, code })
        writeFileSync(join(root, path), gzipSync(data, { level: 1 }))
        return path
      },
    ),
  )
  parentPort.postMessage({
    timing: {
      seconds: Math.round((performance.now() - began) / 10) / 100,
      periods,
      ...breakdown,
    },
  })
}

async function main() {
  const { values } = parseArgs({
    options: {
      seeds: { type: 'string' },
      seed: { type: 'string' },
      from: { type: 'string' },
      years: { type: 'string' },
      every: { type: 'string', default: '20' },
    },
  })
  if ([values.seeds, values.seed, values.from].filter(Boolean).length > 1)
    throw new Error('--seeds、--seed、--from は同時に指定できない')
  const starts = values.from
    ? [values.from]
    : (values.seeds ?? values.seed ?? '2026,0,1').split(',').map(Number)
  const years = Number(values.years ?? (values.from ? 20 : 200)),
    every = Number(values.every)
  if (
    !values.from &&
    (new Set(starts).size !== starts.length ||
      !starts.every((n) => Number.isInteger(n) && n >= 0 && n <= 4294967295))
  )
    throw new Error('--seeds は重複のない0〜4294967295の整数で指定')
  if (!(years > 0) || !(every > 0))
    throw new Error('--years と --every は正の数で指定')
  if (values.from) await readFile(values.from)

  const { build } = await import('vite')
  // 実行中にソースを編集しても影響しないよう、開始時の内容を1つにまとめる。
  const out = await mkdtemp(join(root, 'node_modules/.simulate-'))
  try {
    await build({
      root,
      configFile: false,
      logLevel: 'error',
      publicDir: false,
      build: {
        ssr: 'src/sim/longRun.ts',
        outDir: out,
        sourcemap: true,
        rollupOptions: { output: { entryFileNames: 'sim.mjs' } },
      },
    })
    const bundle = join(out, 'sim.mjs')
    const code = createHash('sha256')
      .update(await readFile(bundle))
      .digest('hex')
      .slice(0, 12)
    await mkdir(join(root, cache), { recursive: true })
    // 古い版のセーブと混ざらないよう、0年目から計算するたびに消す。
    // 再開では、読み込む元と同じ歴史のセーブを残す。
    if (!values.from)
      for (const name of await readdir(join(root, cache)))
        if (/^(seed\d+-[\d.]+\.json\.gz|timing\.json)$/.test(name))
          await rm(join(root, cache, name))

    const results = starts.map(() => [])
    const queue = starts.map((start, i) => ({ start, i }))
    const timings = []
    let failed = false
    const began = performance.now()
    const run = ({ start, i }) =>
      new Promise((resolve, reject) => {
        const worker = new Worker(new URL(import.meta.url), {
          workerData: {
            entry: pathToFileURL(bundle).href,
            bundle,
            code,
            start,
            years,
            every,
          },
        })
        worker.on('message', ({ row, seconds, timing }) => {
          if (timing) {
            timings[i] = { seed: results[i][0].seed, ...timing }
            return
          }
          results[i].push(row)
          if (row.type === 'problem') failed = true
          if (row.type !== 'summary')
            console.error(
              `seed ${row.seed} ${row.year}年 ` +
                (row.type === 'problem' ? '異常: ' + row.text : seconds + '秒'),
            )
        })
        worker.on('error', reject)
        worker.on('exit', resolve)
      })
    const lane = async () => {
      for (let job; (job = queue.shift());) await run(job)
    }
    await Promise.all(Array.from({ length: availableParallelism() }, lane))
    // 完了順に関係なく、指定した順に出力する。2回の結果はdiffで比べられる。
    for (const rows of results)
      for (const row of rows) console.log(JSON.stringify(row))
    const elapsed = ((performance.now() - began) / 1000).toFixed(1)
    console.error(`\n全体 ${elapsed}秒（${starts.length}本を並列に計算）`)
    for (const t of timings) {
      console.error(`\nseed ${t.seed}　${t.seconds}秒`)
      for (const [label, list] of [
        ['処理', t.phases.slice(0, 8)],
        ['ファイル', t.modules.slice(0, 6)],
        ['関数', t.functions.slice(0, 6)],
      ])
        console.error(
          `  ${label}　` +
            list.map((x) => `${x.name} ${x.seconds}秒(${x.pct}%)`).join('、'),
        )
    }
    await writeFile(join(root, timing), JSON.stringify(timings, null, 2))
    console.error(`\n内訳の全体は ${timing}`)
    if (failed) process.exitCode = 1
  } finally {
    await rm(out, { recursive: true, force: true })
  }
}
