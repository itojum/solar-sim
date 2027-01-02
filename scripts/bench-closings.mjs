import { dayProbes, dayProfile, dayReport } from './bench-day.mjs'
import { investmentProbes, investmentProfile, investmentReport } from './bench-investment.mjs'
import { siteProbes, siteProfile, siteReport } from './bench-sites.mjs'

// Only the diagnostic TS bundle uses these boundaries. Start the ground
// interval before the local-only branch so both auctions are measured alike.
// Both paths rejoin at ordersByPort after clearMarket returns.
const commerceDetails = [
  ['commerceOpen', '開市準備・入荷予定'],
  ['commerceLines', '定期契約・旅客便・転売', [
    '  const renewals = wasm?.world ? routeTerms(w, due) : undefined',
    '  for (const l of due) {',
  ]],
  ['commerceGround', '売り手照会・直送準備', '  if (\n    !quays.size &&\n    ports.every((b) => !b.ring && b.bodyId === ports[0].bodyId)'],
  ['groundOpening', '地上の注文・資金枠', '  const state: GroundState = {', 'ground'],
  ['groundLots', '商品別の地上需給・既存契約', "      phase = 'opening'", 'ground'],
  ['groundSpot', '地上の競売・直送比較・成約', [
    '      for (const { book, demand, selling } of markets) if (selling && demand[i]) clearSpot(i, book)',
    '      for (const { book, demand } of markets) if (demand[i]) clearSpot(i, book)',
  ], 'ground'],
  ['groundGaps', '未充足の記録・後処理', '      for (let r = 0; r < regions.length; r++) {', 'ground'],
  ['commerceBids', '宇宙便の入札・順位付け', '  searches.clear()'],
  ['commerceFreight', '配船・混載', '  for (const bids of options)'],
  ['commerceFleet', '港別発注・船隊計画', '  ordersByPort(w, locked)'],
]

// The TS worker completes a region before opening the next one. Accumulate
// repeated intervals within each closing before computing percentiles.
const productionDetails = [
  ['opening', '期首・価格・計器'],
  ['district', '地域台帳・家計注文', [
    '    const d = districts',
    '    const d = sites.length > 1 ? openDistrict(sites, w) : undefined',
  ]],
  ['employment', '訓練・基準賃金・簡易更新', '    const automation = localTech(b, owner).automation'],
  ['offers', '求人条件・採用枠', '  const offers = prepareOffers(', 'labor'],
  ['matching', '応募配分・給与確定', '  settleOffers(', 'labor'],
  ['funding', '給与補填・運転資金・基礎原価', '      supplementWages(w, b)'],
  ['aggregation', '地域企業・生産能力', [
    '      if (!engine?.world) regionalLabor(market, sites)',
    '      regionalLabor(market, sites)',
  ]],
  ['manufacturing', '需要予測・製造', ['    const prepared = manufacture(', '    manufacture(']],
  ['maintenance', '配分・保守・建設', '    if (d) distributeProduction(d)'],
  ['firms', '工場・造船所・基礎施設の審査', '    if (d) reviewRegionalFirms(w, market, sites, pending)'],
  ['settlement', '補助金・生産決済', [
    '  monthly?.run()',
    "  // Every bill of the month is in, so the ground can change for the next one.",
  ]],
]
const details = {
  production: productionDetails,
  commerce: commerceDetails,
}
const detailKeys = Object.values(details).flat().map(([key]) => key)

// Only the diagnostic TS bundle is instrumented. Use boundaries instead of
// wrapping the hot per-site loops. Each interval belongs to one phase.
const phases = [
  ['production', '生産準備・雇用・製造', 'index', [
    '  productionMonth(w, cycle, false, openProductionMonth(w), loans)',
    '  productionMonth(w, false, openProductionMonth(w), loans)',
  ]],
  ['services', 'サービス取引', 'accounts', [
    '  if (engine?.world)\n    networkServices(active, w, reserveMarkets(engine.world, w, active))',
    '  const books = active.map((b) =>',
  ]],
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
  const missing = new Set(['index', 'accounts', 'commerce', 'ground', 'labor', 'credit', 'companyGrowth'])
  return {
    name: 'bench-closings',
    enforce: 'pre',
    transform(source, id) {
      const file = id.match(/\/src\/sim\/(index|accounts|commerce|ground|labor|credit|companyGrowth)\.ts$/)?.[1]
      if (!file) return
      missing.delete(file)
      if (file === 'companyGrowth') return investmentProbes(source)
      source = siteProbes(source, file)
      function insert(marker, key, after = false, method = 'mark') {
        const choices = Array.isArray(marker) ? marker : [marker]
        // Prefer the older boundary where a revision contains both.
        const line = choices.map(m => '\n' + m + '\n').find(m => source.includes(m))
        if (!line || source.split(line).length !== 2) throw Error('月次診断の境界を特定できません ' + key)
        const call = 'globalThis.__benchClosing?.' + method + '("' + key + '");'
        source = source.replace(line, after ? line + call + '\n' : '\n' + call + line)
      }
      for (const [key, , module, marker] of phases)
        if (module === file) insert(marker, key)
      for (const [key, , marker, module = 'accounts'] of productionDetails)
        if (marker && file === module) insert(marker, key, false, 'detail')
      for (const [key, , marker, module = 'commerce'] of commerceDetails)
        if (marker && file === module) insert(marker, key, false, 'detail')
      if (file === 'index') {
        insert(end, 'end', true)
        dayProbes(insert)
      }
      return source
    },
    buildEnd(error) {
      if (!error && missing.size) throw Error('月次診断の対象がありません ' + [...missing])
    },
  }
}

export function closingProfile(now = () => performance.now()) {
  const day = dayProfile(now)
  const investments = investmentProfile(now)
  const sites = siteProfile(now)
  const months = []
  let active, start, previous
  let index = 0
  let current, since
  function flush(time) {
    if (current) active[current] += time - since
    since = time
  }
  function detail(key) {
    const parent = phases[index - 1]?.[0]
    if (!details[parent]?.some(([k]) => k === key))
      throw Error('月次診断の区間が不正です ' + key)
    flush(now())
    current = key
  }
  function mark(key) {
    if (key !== (phases[index]?.[0] ?? 'end'))
      throw Error('月次診断の順序が不正です ' + key)
    if (key === 'people') {
      sites.finish()
      investments.result()
    }
    const time = now()
    if (key === 'production') {
      active = Object.fromEntries(detailKeys.map(k => [k, 0]))
      start = time
    } else {
      flush(time)
      active[phases[index - 1][0]] = time - previous
      if (key === 'end') {
        months.push({ ...active, total: time - start })
        active = undefined
      }
    }
    current = details[key]?.[0][0]
    since = time
    previous = time
    index = key === 'end' ? 0 : index + 1
  }
  function result(expected, days) {
    if (active || expected !== months.length) throw Error('月次診断の決算回数が一致しません')
    const metrics = {}
    for (const key of [...phases.map(p => p[0]), ...detailKeys, 'total']) {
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
    return { count: months.length, metrics, daily: day.result(days), investments: investments.result(), sites: sites.result(metrics.total?.sum ?? 0) }
  }
  return { daily: day.daily, mark, detail, result, sites, investment: investments.mark }
}

export function closingReport(seed, trial, pair) {
  const [a, b] = pair.map(x => x.closings)
  const show = (sample, key) => {
    const row = sample.metrics[key]
    return [row.median.toFixed(2), row.p95?.toFixed(2) ?? '—', row.max.toFixed(2),
      (100 * row.sum / sample.metrics.total.sum).toFixed(1) + '%']
  }
  const rows = phases.flatMap(([key, title]) => [
    [key, title],
    ...(details[key] ?? []).map(([sub, label]) => [sub, '↳ ' + label]),
  ])
  return [
    '### 月次決算の内訳（シード ' + seed + '、試行 ' + trial + '、' + a.count + '回）', '',
    '進行側の経過ミリ秒。割合は決算の累計時間に対する比率。↳ は直前の親区間の内訳。100回未満はP95を省略。診断用の参考値。', '',
    '| 区間 | 元の中央値 | P95 | 最大 | 比率 | 変更後の中央値 | P95 | 最大 | 比率 |',
    '|---|---:|---:|---:|---:|---:|---:|---:|---:|',
    ...[...rows, ['total', '決算全体']].map(([key, title]) =>
      '| ' + [title, ...show(a, key), ...show(b, key)].join(' | ') + ' |'),
    '',
    dayReport(a.daily, b.daily), '',
    investmentReport(pair[0], '比較元'), investmentReport(pair[1], '変更後'),
    siteReport(pair[0], '比較元'), siteReport(pair[1], '変更後'),
  ].join('\n')
}
