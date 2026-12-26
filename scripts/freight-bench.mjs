// node scripts/freight-bench.mjs 変更前のディレクトリ セーブ.json.gz ...
import { deepStrictEqual } from 'node:assert'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { build } from 'vite'

const [before, ...saves] = process.argv.slice(2)
if (!saves.length)
  throw new Error('変更前のディレクトリとセーブを指定してください')

async function load(root) {
  const outDir = await mkdtemp(resolve('node_modules/.freight-'))
  try {
    await build({
      root,
      configFile: false,
      publicDir: false,
      logLevel: 'error',
      build: {
        ssr: true,
        outDir,
        rollupOptions: {
          input: ['haul', 'shapes'].map((name) =>
            join(root, 'src/sim', name + '.ts'),
          ),
          output: { entryFileNames: '[name].mjs' },
        },
      },
    })
    const loadEntry = (name) =>
      import(pathToFileURL(join(outDir, name + '.mjs')).href)
    return { ...(await loadEntry('haul')), ...(await loadEntry('shapes')) }
  } finally {
    await rm(outDir, { recursive: true, force: true })
  }
}

const old = await load(resolve(before))
const current = await load(process.cwd())
const cpu = process.threadCpuUsage ?? process.cpuUsage
for (const path of saves) {
  const { world } = JSON.parse(gunzipSync(await readFile(path)))
  old.layOutWorld(world)
  const bases = Object.values(world.bases)
  // 同じ往路を渡して往復の見積もりだけを比較する。発注・予約はしない。
  const calls = []
  for (const from of bases) {
    if (!from.parked?.length) continue
    for (const to of bases) {
      if (from.bodyId === to.bodyId) continue
      const route = old.cargoRoute(world, from, to)
      if (!route) continue
      for (const mass of [40, 350, 1900])
        calls.push([world, from, to, route, { mass, volume: mass }])
    }
  }
  if (!calls.length) throw new Error(path + ' に見積もり対象なし')
  for (const args of calls)
    deepStrictEqual(current.roundTrip(...args), old.roundTrip(...args))

  // 実行順を入れ替え、初回を除いた7回の中央値を出す。
  const times = [[], []]
  for (let pair = 0; pair < 8; pair++) {
    for (const i of pair % 2 ? [1, 0] : [0, 1]) {
      const quote = i ? current.roundTrip : old.roundTrip
      const start = cpu()
      for (let j = 0; j < 5; j++) for (const args of calls) quote(...args)
      const { user, system } = cpu(start)
      if (pair) times[i].push((user + system) / 1000)
    }
  }
  const [a, b] = times.map((t) => t.sort((x, y) => x - y)[3])
  console.log(path, calls.length, '件一致、5周', a, '→', b, 'ms')
}
