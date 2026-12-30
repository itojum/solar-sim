import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export function percent(ratio) {
  const value = (ratio - 1) * 100
  return (value < 0 ? '−' : '+') + Math.abs(value).toFixed(1) + '%'
}

export function geometricMean(ratios) {
  return Math.exp(
    ratios.reduce((sum, r) => sum + Math.log(r), 0) / ratios.length,
  )
}

export function historyLabel(pairs) {
  if (pairs.every(([a, b]) => a.hash === b.hash)) return '同じ'
  if (pairs.every(([a, b]) => a.layoutHash === b.layoutHash))
    return '項目順のみ'
  return '変化'
}

// 50年・200年の各ランナーで同時に1回ずつ測った比を集計する。
export function summary(results, years = 200) {
  const rows = []
  const ratios = []
  for (const { seed, stats } of results) {
    if (!stats) {
      rows.push(`| ${seed} | — | — | **結果なし** | — |`)
      continue
    }
    if (stats.timing.days !== undefined && stats.timing.days !== Math.round(years * 365.25))
      throw Error(`シード ${seed} の計測日数が一致しません`)
    const { baseUs, headUs } = stats.timing.rounds[0]
    const ratio = headUs / baseUs
    ratios.push(ratio)
    rows.push(
      `| ${seed} | ${(baseUs / 1e6).toFixed(6)} | ${(headUs / 1e6).toFixed(6)} | **${percent(ratio)}** | ${stats.history} |`,
    )
  }
  const change =
    ratios.length === results.length
      ? percent(geometricMean(ratios))
      : `集計未完了（${ratios.length}/${results.length}件）`
  return [
    `### ${years}年の計算時間　${change}`,
    '',
    '| シード | 比較元（秒） | 変更後（秒） | 差 | 歴史 |',
    '|---|---:|---:|---:|---|',
    ...rows,
    '',
    '見出しは各シードのCPU時間比の幾何平均。プラスは変更後が遅い。',
  ].join('\n')
}

// ステップ概要の1 MiB制限を受けないファイルに、各ランナーの出力をそのまま残す。
export function combinedReport(results, years = 200) {
  const sections = results
    .filter(({ stats }) => stats)
    .map(({ seed, report }) => `## シード ${seed}\n\n${report}`)
  return [summary(results, years), ...sections].join('\n\n')
}

function median(values) {
  if (!values.length || values.some((v) => !Number.isFinite(v) || v < 0))
    throw Error('市場再生の測定値が不正です')
  const sorted = values.toSorted((a, b) => a - b)
  const m = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2
}

export function marketSummary(results) {
  const lines = [
    '### 市場再生　20年・200年時点から各120日間',
    '',
    '| シード | 拠点 | 年 | 進行回数 | 出荷 | 到着 | 入力（MB） | 入力準備（ms） | Wasm（ms） | CPU（ms） | CPUの年代差 |',
    '|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|',
  ]
  const ratios = []
  for (const { seed, stats } of results) {
    if (!stats) {
      lines.push(
        `| ${seed} | **結果なし** | — | — | — | — | — | — | — | — | — |`,
      )
      continue
    }
    const { id, results: pair } = stats
    if (pair.length !== 2 || !(pair[0].day < pair[1].day))
      throw Error('市場再生の年代が一致しません')
    let before
    for (const [index, { trade: t, rounds }] of pair.entries()) {
      if (
        !t ||
        !rounds.length ||
        rounds.some((r) => r.trade.bytes !== t.inputBytes)
      )
        throw Error('市場再生の入力量が一致しません')
      const [input, wasm, cpu] = ['inputUs', 'wasmUs', 'cpuUs'].map(
        (k) => median(rounds.map((r) => r.trade[k])) / 1000,
      )
      if (!(cpu > 0)) throw Error('市場再生のCPU時間が不正です')
      if (index) ratios.push(cpu / before)
      else before = cpu
      lines.push(
        `| ${seed} | ${id} | ${index ? 200 : 20} | ${t.calls} | ${t.dispatches} | ${t.arrivals} | ${(t.inputBytes / 1e6).toFixed(2)} | ${input.toFixed(2)} | ${wasm.toFixed(2)} | ${cpu.toFixed(2)} | ${index ? percent(cpu / before) : '—'} |`,
      )
    }
  }
  const change =
    ratios.length === results.length
      ? percent(geometricMean(ratios))
      : `集計未完了（${ratios.length}/${results.length}件）`
  return [
    ...lines,
    '',
    `**再生CPU時間の年代差　${change}**`,
    '',
    '各時間は予熱後の中央値。入力準備・転送とWasmは経過時間。年代差は各シードの200年時点÷20年時点の幾何平均。ゲーム全体の速度比較は含まない。',
  ].join('\n')
}

async function readResult(seed, market) {
  const dir = join('results', `bench-stats-${seed}`)
  try {
    const parsed = JSON.parse(
      await readFile(join(dir, 'bench-stats.json'), 'utf8'),
    )
    const stats = market ? parsed : parsed[0]
    const report = await readFile(join(dir, 'bench-report.md'), 'utf8')
    if (stats.seed !== seed)
      throw new Error(`シード ${seed} の成果物が一致しません`)
    return { seed, stats, report }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
    return { seed }
  }
}

if (import.meta.main) {
  const seeds = process.argv[2].split(',').map(Number)
  const market = process.argv.includes('--market-replay')
  const years = process.argv[3] === '50' ? 50 : 200
  const results = await Promise.all(
    seeds.map((seed) => readResult(seed, market)),
  )
  if (market) {
    const text = marketSummary(results)
    console.log(text)
    const details = results
      .filter((r) => r.stats)
      .map(
        ({ seed, stats }) =>
          '## シード ' +
          seed +
          '\n\n```json\n' +
          JSON.stringify(stats, null, 2) +
          '\n```',
      )
    if (details.length)
      await writeFile('bench-report.md', [text, ...details].join('\n\n'))
  } else {
    console.log(summary(results, years))
    if (results.some(({ stats }) => stats))
      await writeFile('bench-report.md', combinedReport(results, years))
  }
  if (results.some(({ stats }) => !stats)) process.exitCode = 1
}
