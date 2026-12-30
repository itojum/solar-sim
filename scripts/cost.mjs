// 計算量を、コードの各部分の実行回数と長さの積で測る。時間と違い、同じ計算なら
// 毎回同じ値になる。使い方と限界は docs/testing/verification.md を参照。
import { readFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { Session } from 'node:inspector/promises'
import { SourceMap } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import {
  Worker,
  isMainThread,
  parentPort,
  workerData,
} from 'node:worker_threads'
import { gunzipSync } from 'node:zlib'
import { bundleSim } from './bundle.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))

if (isMainThread) await main()
else parentPort.postMessage(await measure(workerData))

async function measure({ bundle, start, years }) {
  const session = new Session()
  session.connect()
  await session.post('Profiler.enable')
  // 読み込みより前に始めないと、関数の途中の分岐が数えられない。
  await session.post('Profiler.startPreciseCoverage', {
    callCount: true,
    detailed: true,
  })
  const url = pathToFileURL(bundle).href
  const { simulate } = await import(url)
  let first = start
  if (typeof start === 'string') {
    const data = readFileSync(start)
    first = JSON.parse(data[0] === 0x1f ? gunzipSync(data) : data)
  }
  simulate(first, years, years, () => {})
  const { result } = await session.post('Profiler.takePreciseCoverage')
  session.disconnect()
  return summarize(result.find((r) => r.url === url).functions, bundle)
}

function summarize(functions, bundle) {
  const source = readFileSync(bundle, 'utf8')
  const map = new SourceMap(JSON.parse(readFileSync(bundle + '.map', 'utf8')))
  const file = (offset) => {
    const before = source.slice(0, offset).split('\n')
    return (
      map
        .findEntry(before.length - 1, before.at(-1).length)
        .originalSource?.replace(/^(\.\.\/)+/, '') ?? ''
    )
  }
  // 範囲は入れ子になる。内側の範囲を除いた長さに、実行回数を掛ける。
  const ranges = functions
    .flatMap((f) =>
      f.ranges.map((r) => ({
        ...r,
        f,
        length: r.endOffset - r.startOffset,
      })),
    )
    .sort((a, b) => a.startOffset - b.startOffset || b.endOffset - a.endOffset)
  const open = []
  for (const r of ranges) {
    while (open.length && open.at(-1).endOffset <= r.startOffset) open.pop()
    if (open.length) open.at(-1).length -= r.endOffset - r.startOffset
    open.push(r)
  }
  let total = 0
  const costs = new Map()
  for (const r of ranges) {
    const cost = r.length * r.count
    total += cost
    costs.set(r.f, (costs.get(r.f) ?? 0) + cost)
  }
  return {
    cost: Math.round(total / 1e4) / 100,
    functions: [...costs]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 15)
      .map(([f, cost]) => ({
        name: f.functionName || '(無名)',
        file: file(f.ranges[0].startOffset),
        calls: f.ranges[0].count,
        pct: Math.round((1000 * cost) / total) / 10,
      })),
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      seeds: { type: 'string' },
      from: { type: 'string' },
      years: { type: 'string', default: '3' },
    },
  })
  if (values.seeds && values.from)
    throw new Error('--seeds と --from は同時に指定できない')
  const years = Number(values.years)
  if (!(years > 0)) throw new Error('--years は正の数で指定')
  const starts = values.from
    ? values.from.split(',')
    : (values.seeds ?? '2026,0,1').split(',').map(Number)
  if (!values.from && !starts.every((n) => Number.isInteger(n) && n >= 0))
    throw new Error('--seeds は0以上の整数で指定')
  const { out, bundle } = await bundleSim(root)
  try {
    const results = await Promise.all(
      starts.map(
        (start) =>
          new Promise((resolve, reject) => {
            new Worker(new URL(import.meta.url), {
              workerData: { bundle, start, years },
            })
              .once('message', resolve)
              .once('error', reject)
          }),
      ),
    )
    results.forEach(({ cost, functions }, i) => {
      const start = typeof starts[i] === 'number' ? 'seed ' : ''
      console.log(`${start}${starts[i]}　${years}年　計算量 ${cost}`)
      for (const f of functions)
        console.log(`  ${f.pct}%　${f.name} ${f.file}　${f.calls}回`)
    })
  } finally {
    await rm(out, { recursive: true, force: true })
  }
}
