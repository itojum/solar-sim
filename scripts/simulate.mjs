// 画面を使わずに長期の歴史を計算し、統計をJSON Linesで標準出力に書く。
// 使い方と出力の読み方は docs/verification.md を参照。
import { mkdtemp, rm } from 'node:fs/promises'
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

if (isMainThread) await main()
else {
  const { entry, seed, years, every } = workerData
  const { simulate } = await import(entry)
  simulate(seed, years, every, (row) => parentPort.postMessage(row))
}

async function main() {
  const { values } = parseArgs({
    options: {
      seeds: { type: 'string', default: '2026,0,1' },
      years: { type: 'string', default: '200' },
      every: { type: 'string', default: '20' },
    },
  })
  const seeds = values.seeds.split(',').map(Number)
  const years = Number(values.years),
    every = Number(values.every)
  if (
    !seeds.every((n) => Number.isSafeInteger(n) && n >= 0) ||
    !(years > 0) ||
    !(every > 0)
  )
    throw new Error('--seeds は0以上の整数、--years と --every は正の数で指定')

  const root = fileURLToPath(new URL('..', import.meta.url))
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
        rollupOptions: { output: { entryFileNames: 'sim.mjs' } },
      },
    })
    const entry = pathToFileURL(join(out, 'sim.mjs')).href
    const results = seeds.map(() => [])
    const queue = seeds.map((seed, i) => ({ seed, i }))
    let failed = false
    const run = ({ seed, i }) =>
      new Promise((resolve, reject) => {
        const started = performance.now()
        const worker = new Worker(new URL(import.meta.url), {
          workerData: { entry, seed, years, every },
        })
        worker.on('message', (row) => {
          results[i].push(row)
          if (row.type === 'problem') failed = true
          if (row.type !== 'summary')
            console.error(
              `seed ${seed} ${row.year}年 ` +
                (row.type === 'problem' ? '異常: ' + row.text : '経過'),
            )
        })
        worker.on('error', reject)
        worker.on('exit', () => {
          const seconds = ((performance.now() - started) / 1000).toFixed(1)
          console.error(`seed ${seed} 終了 ${seconds}秒`)
          resolve()
        })
      })
    const lane = async () => {
      for (let job; (job = queue.shift());) await run(job)
    }
    await Promise.all(Array.from({ length: availableParallelism() }, lane))
    // 完了順に関係なく、指定した順に出力する。2回の結果はdiffで比べられる。
    for (const rows of results)
      for (const row of rows) console.log(JSON.stringify(row))
    if (failed) process.exitCode = 1
  } finally {
    await rm(out, { recursive: true, force: true })
  }
}
