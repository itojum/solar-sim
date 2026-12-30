// Instrument the two Node bundles only. Match each boundary exactly once so
// a refactor cannot silently move the clocks or drop part of the comparison.
export function residentProbe() {
  const seen = new Set()
  return {
    name: 'resident-bench',
    enforce: 'pre',
    transform(source, id) {
      const file = id.split('/').at(-1)
      if (!id.endsWith('/src/sim/' + file)) return
      function insert(anchor, before, after) {
        if (source.split(anchor).length !== 2)
          throw new Error('常駐Benchの計測位置を確認してください ' + anchor)
        source = source.replace(anchor, [before, anchor, after].join('\n'))
      }
      const start = (k) => 'const __' + k + '=performance.now();'
      const end = (k) =>
        'globalThis.__closing.' + k + ' += performance.now()-__' + k + ';'
      if (file === 'index.ts') {
        insert(
          source.includes('const reports = productionMonth(')
            ? 'const reports = productionMonth(w, cycle, false, openProductionMonth(w))'
            : source.includes('productionMonth(w, cycle, false, openProductionMonth(w))')
            ? 'productionMonth(w, cycle, false, openProductionMonth(w))'
            : 'productionMonth(w, cycle)',
          'globalThis.__closing={setup:0,input:0,wasm:0,write:0,sales:0,total:0};' +
            start('total'),
          end('total') + 'globalThis.__closes.push(globalThis.__closing);',
        )
      } else if (file === 'accounts.ts') {
        insert('const monthly = engine?.production', start('setup'), '')
        insert(
          source.includes('monthly?.begin(areas.length, all.length, scratchWords)')
            ? 'monthly?.begin(areas.length, all.length, scratchWords)'
            : source.includes('distributionReserve(largestDistrict)')
            ? 'monthly?.begin(areas.length, all.length, distributionReserve(largestDistrict))'
            : 'monthly?.begin(areas.length, all.length)',
          '',
          end('setup'),
        )
        insert('monthly?.run()', start('wasm'), end('wasm'))
      } else if (file === 'products.ts') {
        // Newer builds write orders while forecasting. Keep the clock
        // after that forecast, just before final demand preparation.
        const ready = 'if (batch && block && monthly) {'
        if (source.includes(ready)) insert(ready, '', start('input'))
        else insert('const block = monthly.area(batchIndex ?? 0)', start('input'), '')
        insert(
          'if (batchIndex !== undefined) return prepared',
          end('input'),
          '',
        )
        insert(
          'export function finishProduction(prepared: Prepared) {',
          '',
          start('write'),
        )
        insert(
          source.includes('if (prepared.tasks) applyLearning')
          ? 'if (prepared.tasks) applyLearning(sites, prepared.tasks.learning)\n  else if (!district) learnLocalProduction(b, installed(b), batch.lines)'
          : 'if (!district) learnLocalProduction(b, installed(b), batch.lines)',
          end('write') + start('sales'),
          '',
        )
        insert('    rivals,\n    prepared,\n  )', '', end('sales'))
      } else return
      seen.add(file)
      return source
    },
    buildEnd(error) {
      if (!error && seen.size !== 3)
        throw new Error('常駐Benchの計測位置が不足しています')
    },
  }
}

export function residentReport(seed, pair) {
  const [a, b] = pair
  if (a.hash !== b.hash || a.production.areas !== b.production.areas)
    throw new Error('常駐化で世界または地域数が変わりました ' + seed)
  if (!b.residency.hits) throw new Error('常駐列の再利用がありません')
  for (const r of pair) {
    if (r.closes.length !== r.production.calls)
      throw new Error('決算回数が一致しません')
    for (const row of r.closes) {
      for (const v of Object.values(row))
        if (!(v >= 0 && Number.isFinite(v))) throw new Error('計測値が不正です')
      row.io = row.setup + row.input + row.write
      row.full = row.io + row.wasm + row.sales
      if (row.full > row.total + 0.001)
        throw new Error('計測区間が重複しています')
    }
  }
  const avg = (rows, k) =>
    (rows.reduce((s, r) => s + r[k], 0) / rows.length).toFixed(4)
  console.log(
    '\n### 常駐試験 シード ' + seed + '（転記式 → 常駐式、平均ms/決算）',
  )
  console.log(
    '\n| 年 | 入出力 | Wasm | 販売まで | 月次生産全体 |\n|---|---|---|---|---|',
  )
  let start = 0
  for (let year = 20; year <= 200; year += 20) {
    const end =
      year === 200
        ? a.closes.length
        : Math.floor(Math.ceil(year * 365.2425) / 30)
    const cells = ['io', 'wasm', 'full', 'total'].map((k) =>
      pair.map((r) => avg(r.closes.slice(start, end), k)).join(' → '),
    )
    console.log('| ' + year + ' | ' + cells.join(' | ') + ' |')
    start = end
  }
  console.log('\n常駐列の初回・再配置と再利用 ' + JSON.stringify(b.residency))
  return {
    hash: a.hash,
    residency: b.residency,
    base: a.closes,
    head: b.closes,
  }
}
