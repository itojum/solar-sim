// Only the diagnostic TS bundle is instrumented. Use boundaries instead of
// wrapping the hot per-site loops. Each interval belongs to one phase.
const phases = [
  ['production', '生産準備・雇用・製造', 'index', '  productionMonth(w, cycle, false, openProductionMonth(w), loans)'],
  ['services', 'サービス取引', 'accounts', '  if (engine?.world)\n    networkServices(active, w, reserveMarkets(engine.world, w, active))'],
  ['households', 'サービス決算・家計', 'accounts', '  if (w.orbitalDepots) closeOrbitOrders(w)'],
  ['institutions', '制度・投入記録', 'index', '  const sites = baseIndex(w).all'],
  ['commerce', '市場・輸送手配', 'index', '      const orders = commerce(w, cycle, loans)'],
  ['exports', '輸出調査・仕入れ', 'index', '      surveyExports(w, orders)'],
  ['accounts', '交易集計・国民経済計算', 'index', '    updateBilateralTrade(w)'],
  ['finance', '予算・金融・企業決算', 'index', '  reviewSalvage(w)'],
  ['people', '移住・人口・植民地', 'index', '  migrate(w)'],
  ['policy', '統計・政策・主権', 'index', '  observeEconomy(w)'],
]
const end = '  generations(w)'

export function closingPlugin() {
  const missing = new Set(['index', 'accounts'])
  return {
    name: 'bench-closings',
    enforce: 'pre',
    transform(source, id) {
      const file = id.match(/\/src\/sim\/(index|accounts)\.ts$/)?.[1]
      if (!file) return
      missing.delete(file)
      function insert(marker, key, after = false) {
        const line = '\n' + marker + '\n'
        if (source.split(line).length !== 2) throw Error('月次診断の境界を特定できません ' + key)
        const call = 'globalThis.__benchClosing?.mark("' + key + '");'
        source = source.replace(line, after ? line + call + '\n' : '\n' + call + line)
      }
      for (const [key, , module, marker] of phases)
        if (module === file) insert(marker, key)
      if (file === 'index') insert(end, 'end', true)
      return source
    },
    buildEnd(error) {
      if (!error && missing.size) throw Error('月次診断の対象がありません ' + [...missing])
    },
  }
}

export function closingProfile(now = () => performance.now()) {
  const months = []
  let active, start, previous
  let index = 0
  function mark(key) {
    if (key !== (phases[index]?.[0] ?? 'end'))
      throw Error('月次診断の順序が不正です ' + key)
    const time = now()
    if (key === 'production') {
      active = {}
      start = time
    } else {
      active[phases[index - 1][0]] = time - previous
      if (key === 'end') {
        months.push({ ...active, total: time - start })
        active = undefined
      }
    }
    previous = time
    index = key === 'end' ? 0 : index + 1
  }
  function result(expected) {
    if (active || expected !== months.length) throw Error('月次診断の決算回数が一致しません')
    const metrics = {}
    for (const key of [...phases.map(p => p[0]), 'total']) {
      const sorted = months.map(m => m[key]).sort((a, b) => a - b)
      const n = sorted.length
      if (!n) continue
      metrics[key] = {
        sum: sorted.reduce((a, b) => a + b, 0),
        median: (sorted[(n - 1) >> 1] + sorted[n >> 1]) / 2,
        max: sorted[n - 1],
        ...(n >= 100 && { p95: sorted[Math.ceil(n * 0.95) - 1] }),
      }
    }
    return { count: months.length, metrics }
  }
  return { mark, result }
}

export function closingReport(seed, trial, pair) {
  const [a, b] = pair.map(x => x.closings)
  const show = (sample, key) => {
    const row = sample.metrics[key]
    return [row.median.toFixed(2), row.p95?.toFixed(2) ?? '—', row.max.toFixed(2),
      (100 * row.sum / sample.metrics.total.sum).toFixed(1) + '%']
  }
  return [
    '### 月次決算の内訳（シード ' + seed + '、試行 ' + trial + '、' + a.count + '回）', '',
    '進行側の経過ミリ秒。割合は決算の累計時間に対する比率。100回未満はP95を省略。診断用の参考値。', '',
    '| 区間 | 元の中央値 | P95 | 最大 | 比率 | 変更後の中央値 | P95 | 最大 | 比率 |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|',
    ...[...phases, ['total', '決算全体']].map(([key, title]) =>
      '| ' + [title, ...show(a, key), ...show(b, key)].join(' | ') + ' |'),
    '',
  ].join('\n')
}
