// V8の診断は時間計測から独立させる。後続シードは前の世界の
// 実行で最適化されたコードを使うため、Benchと同じ順で進める。
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const replay = `
  const { createWorld, step } = await import(process.argv[1])
  const [warmup, days, ...seeds] = process.argv.slice(2).map(Number)
  for (const [i, seed] of [seeds[0], ...seeds].entries()) {
    const world = createWorld(seed)
    const end = i === 0 ? warmup : days
    for (let day = 0; day < end; day++) step(world)
    console.log('END_REPLAY')
  }
`

export function deoptCounts(log, periods) {
  const sections = log.split(/^END_REPLAY\r?$/m)
  if (sections.length !== periods + 1) throw new Error('V8診断の区間が不明')
  return sections.slice(0, periods).map((part) => {
    const invalidated = part.match(/^\[marking dependent code .*$/gm) ?? []
    const bailouts = part.match(/^\[bailout .*$/gm) ?? []
    const functions = new Map()
    for (const line of bailouts) {
      const name = line.match(/<JSFunction ([\w$]+) \(sfi =/)?.[1]
      if (name) functions.set(name, (functions.get(name) ?? 0) + 1)
    }
    return {
      invalidated: invalidated.length,
      bailouts: bailouts.length,
      wrongMap: bailouts.filter((line) => line.includes('reason: wrong map)')).length,
      functions,
    }
  })
}

export function deoptReport(seeds, bundles, warmup, days) {
  const labels = ['予熱', ...seeds]
  const [base, head] = bundles.map((bundle) => {
    const log = execFileSync(process.execPath, [
      '--single-threaded', '--trace-deopt', '--input-type=module', '-e',
      replay, pathToFileURL(bundle).href, String(warmup), String(days), ...seeds.map(String),
    ], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
    return deoptCounts(log, labels.length)
  })
  const rows = labels.map((label, i) => {
    const a = base[i], b = head[i]
    const names = [...new Set([...a.functions.keys(), ...b.functions.keys()])]
    const peak = (k) => Math.max(a.functions.get(k) ?? 0, b.functions.get(k) ?? 0)
    const top = names.sort((x, y) => peak(y) - peak(x)).slice(0, 5)
      .map((k) => `${k} ${a.functions.get(k) ?? 0}→${b.functions.get(k) ?? 0}`)
    return `| ${label} | ${a.invalidated}→${b.invalidated} | ${a.bailouts}→${b.bailouts} | ${a.wrongMap}→${b.wrongMap} | ${top.join('、')} |`
  })
  return [
    '\n### V8の最適化解除（別プロセスで再実行、比較元→変更後）',
    '',
    '| シード | 無効化 | 実行中の解除 | うち wrong map | 解除の多い関数 |',
    '|---|---:|---:|---:|---|',
    ...rows,
    '',
    '診断はCPU時間に含めず、記録件数から短縮率は推定しない。',
  ].join('\n')
}
