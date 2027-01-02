// The scans plugin already counts candidates inside the loops. Time each
// entire list so the cost of reading the clock scales with investors.
const boundaries = [
  ['    const { suppliers, customers } = industryIndex(live)', 'catalog'],
  ['    const candidates = opportunities(w, investors, customers)', 'end', true],
  ['  for (const site of sites) {', 'sites'],
  ['  for (const target of suppliers) {', 'suppliers'],
  ['  if (!winner) return', 'end'],
]

export function investmentProbes(source) {
  for (const [marker, key, after] of boundaries) {
    const line = '\n' + marker
    if (source.split(line).length !== 2)
      throw Error('企業投資の境界を特定できません ' + marker)
    const call = '\nglobalThis.__benchClosing?.investment("' + key + '");'
    source = source.replace(line, after ? line + call : call + line)
  }
  return source
}

const titles = { catalog: '産業索引・候補一覧作成', sites: '事業所比較', suppliers: '仕入先比較' }

export function investmentProfile(now) {
  const rows = Object.fromEntries(Object.keys(titles).map(key => [key, { calls: 0, ms: 0 }]))
  let current, start
  function mark(key) {
    const time = now()
    if (current ? key !== (current === 'sites' ? 'suppliers' : 'end')
      : key !== 'catalog' && key !== 'sites')
      throw Error('企業投資の計測順序が不正です ' + key)
    if (current) {
      rows[current].ms += time - start
      rows[current].calls++
    }
    current = key === 'end' ? undefined : key
    start = time
  }
  function result() {
    if (current) throw Error('企業投資の計測が未完了です')
    return rows
  }
  return { mark, result }
}

export function investmentReport(sample, side) {
  const { investments, metrics } = sample.closings
  if (!investments || !sample.wallUs || !metrics.total?.sum) return ''
  const visits = { sites: sample.scans?.investorSites, suppliers: sample.scans?.investorSuppliers }
  const rows = Object.entries(investments).map(([key, { calls, ms }]) => {
    const n = visits[key]
    return '| ' + [titles[key], calls, n ?? '—', ms.toFixed(3),
      n ? (1000 * ms / n).toFixed(3) : '—',
      (100 * ms / metrics.total.sum).toFixed(3) + '%',
      (100000 * ms / sample.wallUs).toFixed(3) + '%'].join(' | ') + ' |'
  })
  return [
    '#### 年次の企業投資（' + side + '）', '',
    '比較は企業ごとに候補一覧をまとめて計時。空の一覧も回数に含む。決算時間の内数。', '',
    '| 区間 | 回数 | 候補件数 | 合計ms | μs/候補 | 対決算 | 対全体 |',
    '|---|---:|---:|---:|---:|---:|---:|', ...rows, '',
  ].join('\n')
}
