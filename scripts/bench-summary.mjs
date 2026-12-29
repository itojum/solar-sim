import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

export function percent(ratio) {
  const value = (ratio - 1) * 100
  return (value < 0 ? '−' : '+') + Math.abs(value).toFixed(1) + '%'
}

export function geometricMean(ratios) {
  return Math.exp(ratios.reduce((sum, r) => sum + Math.log(r), 0) / ratios.length)
}

export function historyLabel(pairs) {
  if (pairs.every(([a, b]) => a.hash === b.hash)) return '同じ'
  if (pairs.every(([a, b]) => a.layoutHash === b.layoutHash)) return '項目順のみ'
  return '変化'
}

// 200年の各ランナーで同時に1回ずつ測った比を集計する。
export function summary(results) {
  const rows = []
  const ratios = []
  const details = []
  for (const { seed, stats, report } of results) {
    if (!stats) {
      rows.push(`| ${seed} | — | — | **結果なし** | — |`)
      continue
    }
    const { baseUs, headUs } = stats.timing.rounds[0]
    const ratio = headUs / baseUs
    ratios.push(ratio)
    rows.push(
      `| ${seed} | ${(baseUs / 1e6).toFixed(6)} | ${(headUs / 1e6).toFixed(6)} | **${percent(ratio)}** | ${stats.history} |`,
    )
    details.push(`<details><summary>シード ${seed} の詳細</summary>\n\n${report}\n\n</details>`)
  }
  const change = ratios.length === results.length
    ? percent(geometricMean(ratios))
    : `集計未完了（${ratios.length}/${results.length}件）`
  const overview = [
    `### 200年の計算時間　${change}`,
    '',
    '| シード | 比較元（秒） | 変更後（秒） | 差 | 歴史 |',
    '|---|---:|---:|---:|---|',
    ...rows,
    '',
    '見出しは各シードのCPU時間比の幾何平均。プラスは変更後が遅い。',
  ].join('\n')
  const full = [overview, ...details].join('\n\n')
  // GitHub Actionsのステップ概要は1 MiBまで。
  return Buffer.byteLength(full) < 1024 * 1024
    ? full
    : overview + '\n\n詳細は各シードの成果物 bench-report.md を参照してください。'
}

async function readResult(seed) {
  const dir = join('results', `bench-stats-${seed}`)
  try {
    const [stats] = JSON.parse(await readFile(join(dir, 'bench-stats.json'), 'utf8'))
    const report = await readFile(join(dir, 'bench-report.md'), 'utf8')
    if (stats.seed !== seed) throw new Error(`シード ${seed} の成果物が一致しません`)
    return { seed, stats, report }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    return { seed }
  }
}

if (import.meta.main) {
  const seeds = process.argv[2].split(',').map(Number)
  const results = await Promise.all(seeds.map(readResult))
  console.log(summary(results))
  if (results.some(({ stats }) => !stats)) process.exitCode = 1
}
