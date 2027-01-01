import { readFile } from 'node:fs/promises'

export function compare(a, b, keys) {
  if (!keys.length || ['node', 'seed', 'days', 'warm', 'cpuIntervalUs', 'heapIntervalBytes']
    .some(k => a[k] == null || a[k] !== b[k])) throw Error('対象関数または診断条件を確認してください')
  for (const v of [a.cpu, a.heap, b.cpu, b.heap]) {
    if (v.months !== Math.floor(a.days / 30) || !v.world || !v.history ||
        v.world !== a.cpu.world || v.history !== a.cpu.history)
      throw Error('診断間の月別指標または最終世界が不一致')
  }
  const lines = ['進行側の診断。CPU標本数 / 配下を含む標本数 / 配下を含む推定割当KiB。',
    '標本なしは — 。配下の重複に注意。通常Benchで全体差を別途確認する。',
    '', '|対象|比較元|変更後|', '|---|---:|---:|']
  function row(key, format) {
    lines.push('| ' + [key, format(a), format(b)].join(' | ') + ' |')
  }
  row('CPU全標本（待機を含む）', x => x.cpu.total)
  row('推定割当KiB', x => Math.round(x.heap.total / 1024))
  row('CPU診断のGC回数 / 経過ms', x => x.cpu.gcCount + ' / ' + x.cpu.gcElapsedMs.toFixed(2))
  for (const key of keys) {
    row(key, x => [x.cpu.self[key] ?? '—', x.cpu.inclusive[key] ?? '—',
      x.heap.inclusive[key] ? Math.round(x.heap.inclusive[key] / 1024) : '—'].join(' / '))
  }
  return lines.join('\n')
}

if (import.meta.main) {
  const [base, head, ...keys] = process.argv.slice(2)
  const load = async path => JSON.parse(await readFile(path, 'utf8'))
  console.log(compare(await load(base), await load(head), keys))
}
