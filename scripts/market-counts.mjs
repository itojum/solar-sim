// 国家天体の月次処理と臨時の再計画の回数を調べる。実行時間の比較には Bench を使う。
// node scripts/market-counts.mjs [比較する版のソースディレクトリ]
import { mkdtemp, rm } from 'node:fs/promises'
import { Session } from 'node:inspector/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build } from 'vite'

const here = fileURLToPath(new URL('..', import.meta.url))
const root = resolve(process.argv[2] ?? here)
const outDir = await mkdtemp(join(here, 'node_modules/.market-counts-'))
const session = new Session()
const tracked = [
  'productionMonth',
  'refresh',
  'manufacture',
  'settleHouseholds',
  'reviewFactories',
  'bookSale',
]

try {
  await build({
    root,
    configFile: false,
    logLevel: 'error',
    publicDir: false,
    build: {
      ssr: 'src/sim/index.ts',
      outDir,
      emptyOutDir: false,
      rollupOptions: { output: { entryFileNames: 'step.mjs' } },
    },
  })
  session.connect()
  await session.post('Profiler.enable')
  await session.post('Profiler.startPreciseCoverage', {
    callCount: true,
    detailed: true,
  })
  const url = pathToFileURL(join(outDir, 'step.mjs')).href
  const { createWorld, step } = await import(url)
  for (const seed of [2026, 0, 1]) {
    const w = createWorld(seed)
    // 世界作成と開始前の24期を除外し、ちょうど12回の決算を比較する。
    await session.post('Profiler.takePreciseCoverage')
    for (let i = 0; i < 360; i++) step(w)
    const { result } = await session.post('Profiler.takePreciseCoverage')
    const bundle = result.find((r) => r.url === url)
    const calls = {}
    // 直送分も既存の bookSale 列に含める。旧版には共通の記帳関数がない。
    const delivery = bundle.functions.some(
      (f) => f.functionName.replace(/\$\d+$/, '') === 'recordDelivery',
    )
    for (const name of tracked) {
      const target = name === 'bookSale' && delivery ? 'recordDelivery' : name
      const matches = bundle.functions.filter(
        (f) => f.functionName.replace(/\$\d+$/, '') === target,
      )
      if (matches.length !== 1) throw Error(name + ' の関数を特定できません')
      calls[name] = matches[0].ranges[0].count
    }
    console.log(JSON.stringify({ seed, days: 360, ...calls }))
  }
} finally {
  session.disconnect()
  await rm(outDir, { recursive: true, force: true })
}
