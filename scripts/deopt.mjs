// V8の診断は時間計測から独立させる。後続シードは前の世界の
// 実行で最適化されたコードを使うため、Benchと同じ順で進める。
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'

const replay = `
  const { writeSync } = await import("node:fs")
  globalThis.crossOriginIsolated = true
  const { createWorld, step, Monthly } = await import(process.argv[1])
  const [warmup, days, ...seeds] = process.argv.slice(2).map(Number)
  for (const [i, seed] of [seeds[0], ...seeds].entries()) {
    const world = createWorld(seed)
    const monthly = new Monthly()
    const end = i === 0 ? warmup : days
    for (let day = 0; day < end; day++) monthly.advance(day % 30, () => step(world))
    writeSync(1, '\\nEND_REPLAY\\n')
  }
`

// Only count a contiguous run immediately before a simulated field widens.
// Adjacency is a diagnostic clue, not proof of a causal relationship.
function numericChanges(part) {
  const fields = new Map()
  let count = 0
  for (const line of part.split(/\r?\n/)) {
    if (line.startsWith('[marking dependent code ')) {
      count++
      continue
    }
    if (count) {
      const match = line.match(/^\[generalizing\]([\w$]+):s\{[^}]*\}->d\{.*sim\.mjs:\d+\]$/)
      if (match) fields.set(match[1], (fields.get(match[1]) ?? 0) + count)
    }
    count = 0
  }
  return fields
}

export function deoptCounts(log, periods) {
  const sections = log.split('END_REPLAY')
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
      fields: numericChanges(part),
    }
  })
}

// Keep the compiler's own phase times separate from the measured CPU time.
// The same source can be optimized again after a bailout or via OSR.
export function compilationCosts(log) {
  const costs = new Map()
  for (const line of log.split(/\r?\n/)) {
    const match = line.match(/^\[completed compiling \S+ <JSFunction ([\w$]+) \(sfi = .*?\(target TURBOFAN_JS\).*? took ([\d.]+), ([\d.]+), ([\d.]+) ms\]$/)
    if (!match) continue
    const [, name, prepare, compile, finish] = match
    const row = costs.get(name) ?? { count: 0, ms: 0 }
    row.count++
    row.ms += Number(prepare) + Number(compile) + Number(finish)
    costs.set(name, row)
  }
  return costs
}

function compilationReport(costs) {
  const [base, head] = costs
  const names = [...new Set([...base.keys(), ...head.keys()])]
  const peak = (key) => Math.max(base.get(key)?.ms ?? 0, head.get(key)?.ms ?? 0)
  const cell = (row) => row ? Math.round(row.ms) + ' ms（' + row.count + '回）' : '—'
  return [
    '',
    '### TurboFanのコンパイル時間（予熱と全シードの診断合計）',
    '',
    '| 関数名 | 比較元 | 変更後 |',
    '|---|---:|---:|',
    ...names.sort((a, b) => peak(b) - peak(a)).slice(0, 10)
      .map((key) => '| ' + key + ' | ' + cell(base.get(key)) + ' | ' + cell(head.get(key)) + ' |'),
    '',
    'V8が報告した3工程の合計。初回と再コンパイルを含み、同名関数は合算。計測本体のCPU時間とは別の参考値。',
  ]
}

export function deoptReport(seeds, bundles, warmup, days) {
  const labels = ['予熱', ...seeds]
  const costs = []
  const [base, head] = bundles.map((bundle) => {
    const log = execFileSync(process.execPath, [
      '--single-threaded', '--trace-opt', '--trace-deopt', '--trace-generalization', '--input-type=module', '-e',
      replay, pathToFileURL(bundle).href, String(warmup), String(days), ...seeds.map(String),
    ], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    costs.push(compilationCosts(log))
    return deoptCounts(log, labels.length)
  })
  const rows = labels.map((label, i) => {
    const a = base[i], b = head[i]
    function top(left, right) {
      const names = [...new Set([...left.keys(), ...right.keys()])]
      const peak = (key) => Math.max(left.get(key) ?? 0, right.get(key) ?? 0)
      return names.sort((x, y) => peak(y) - peak(x)).slice(0, 5)
        .map((key) => `${key} ${left.get(key) ?? 0}→${right.get(key) ?? 0}`)
        .join('、') || '—'
    }
    return `| ${label} | ${a.invalidated}→${b.invalidated} | ${a.bailouts}→${b.bailouts} | ${a.wrongMap}→${b.wrongMap} | ${top(a.functions, b.functions)} | ${top(a.fields, b.fields)} |`
  })
  return [
    '\n### V8の最適化解除（別プロセスで再実行、比較元→変更後）',
    '',
    '| シード | 無効化 | 実行中の解除 | うち wrong map | 解除の多い関数 | 小数への切替直前の無効化 |',
    '|---|---:|---:|---:|---|',
    ...rows,
    '',
    '小数欄は直前に連続した無効化の件数。因果関係は別途確認する。診断はCPU時間に含めず、記録件数から短縮率は推定しない。',
    ...compilationReport(costs),
  ].join('\n')
}
