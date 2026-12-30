import { pairedReport } from './bench-monthly.mjs'
import { monthlyAverageReport } from './bench-average.mjs'
// Vite inserts clocks in a separate diagnostic bundle only. The actual
// 50/200-year Bench and the two CPU profiles never import this bundle.
import { pathToFileURL } from 'node:url'

// Only diagnostics inject a Wasm alternative to the TS settlement loop.
// Older revisions already contain the branch. Keep them comparable.
function dailyVariant(source) {
  if (source.includes('const utilities = dailyBatch(wasm?.world)')) return source
  const opening = '  const { day, wars } = w'
  const end = '  if (yards) advanceYards(w, yards)'
  if (source.split(opening).length !== 2 || source.split(end).length !== 2)
    throw Error('日次拠点の計測区間を確認してください')
  return "import { dailyBatch } from '../wasm/utilities'\n" + source
    .replace(opening, opening + `
  const utilities = dailyBatch(wasm?.world)
  if (utilities) {
    const emergencies: Base[] = []
    for (let i = 0; i < bases.length; i++) {
      const b = bases[i]
      utilities.prepare(bases, i, day, wars)
      if (utilities.apply(b, day) && slot) emergencies.push(b)
      if (b.shipOrders?.length) (yards ??= []).push(b)
    }
    for (const b of emergencies) refresh(b, w.factions[b.ownerId])
  } else {`)
    .replace(end, '  }\n' + end)
}

// Short-circuit order in settle() assigns exactly one first rejection.
// Keep diagnostics out of both production and the timed comparison.
const rejections = [
  ['reserves', '手元資金', 'data[at + 65] !== x.reserves'],
  ['grants', '補助金', 'data[c + 5] !== (x.subsidy ?? 0)'],
  ['sales', '売上', 'data[at + 21] !== x.revenue'],
  ['inventory', '在庫増減', 'data[at + 24] !== x.stockChange'],
  ['profit', '利益', 'data[at + 28] !== r.profit'],
  ['advances', '貨物融資残高', 'data[c + 10] !== (x.advanced ?? 0)'],
]

export function handoffProbe() {
  const seen = new Set()
  let combined = false
  return {
    name: 'bench-handoff',
    enforce: 'pre',
    transform(source, id) {
      const file = id.split('/').at(-1)
      if (id.endsWith('/src/wasm/bench.ts'))
        return source + "\nexport { layOutWorld } from '../sim/shapes'\n"
      if (!id.endsWith('/src/sim/' + file) && !id.endsWith('/src/wasm/utilities.ts')) return
      function replace(anchor, code) {
        if (source.split(anchor).length !== 2)
          throw Error('日次・月次の計測位置を確認してください ' + file + ' ' + anchor)
        source = source.replace(anchor, () => code)
      }
      const start = k => 'const __' + k + ' = performance.now();'
      const end = k => 'globalThis.__times.' + k + ' += performance.now() - __' + k + ';'
      const before = (anchor, code) => replace(anchor, code + '\n' + anchor)
      const after = (anchor, code) => replace(anchor, anchor + '\n' + code)
      const wrap = (anchor, k) => replace(anchor, [start(k), anchor, end(k)].join('\n'))
      if (file === 'index.ts') {
        source = dailyVariant(source)
        replace('const utilities = dailyBatch(wasm?.world)',
          start('shift') + '\nconst utilities = dailyBatch(globalThis.__daily)')
        before('if (yards) advanceYards(w, yards)', end('shift'))
        replace('if (!slot) closeMonth(w, cycle)',
          'if (!slot) { ' + start('close') + ' closeMonth(w, cycle); ' + end('close') + ' }')
        before('let limit = slot', start('plan'))
        after('emigrate(w, f, current)\n  }', end('plan'))
      } else if (file === 'utilities.ts') {
        after('if (index !== 0) return', start('pack'))
        const run = 'const ptr = api.utilities(day, count, 1)'
        replace(run, [end('pack'), start('compute'), run, end('compute'),
          'globalThis.__times.blocks++'].join('\n'))
      } else if (file === 'accounts.ts') {
        const begin = 'monthly?.begin(areas.length, all.length, scratchWords)'
        if (source.includes('applyUpkeep(operating.upkeep')) {
          // The scratch bound now scans workplace and construction rosters.
          before('const environment = monthly?.combined', start('setup'))
          if (source.includes('const fiscalWords = ')) {
            after(source.includes('const scratchStart = environment')
              ? 'const scratchStart = environment ? monthly!.allocate(0).byteOffset : 0'
              : 'const fiscalWords = finance?.bind(monthly!).length ?? 0', end('setup'))
            before('finance?.seal()', start('input'))
            if (source.includes('prepareAgreements(w, batches, monthly, scratchStart, tariffs)'))
              before('monthly?.run()', end('input'))
            else after('finance?.seal()', end('input'))
          } else after('const globalWords = environment?.bind(monthly!).length ?? 0', end('setup'))
          wrap('sizes[12] = environment.link(sites, prepared.monthly).length', 'input')
          if (source.includes('payments?.cargo()')) wrap('payments?.cargo()', 'output')
          // Include only the posting attempts. TS fallback, construction
          // and lender decisions remain outside the data transfer totals.
          const post = anchor => replace(anchor,
            '(() => { ' + start('output') + ' const result = ' + anchor + '; ' +
            end('output') + ' return result })()')
          // Count accepted results, not speculatively computed rows. Only
          // include sites with a grid, retired goods or an active campus.
          after('const operating = tasks?.operating', [
            'const hits = globalThis.__times.sites;',
            'hits.total += sites.length;',
            'if (operating) hits.upkeep += sites.length;',
            'if (operating?.housing && !operating.work) hits.housing += sites.length;',
          ].join('\n'))
          before('if (!posted) repairHomes(b)', 'if (posted) hits.localHomes++;')
          before('if (!built) develop(w, b, owner)',
            'if (b.grid) { hits.grids++; if (built) hits.development++; }' +
            'if (b.kind === "city") { hits.cities++; if (operating?.housing && !operating.work) hits.localHomes++; }' +
            'const retiring = !!b.households?.retiredGoods;')
          before('if (!recycled) {',
            'if (retiring) { hits.retired++; if (recycled) hits.recycling++; }')
          replace('if (!recycled || !operating.academy?.post(b))', [
            'const campus = recycled && operating.academy?.post(b);',
            'if (b.academy?.active) { hits.active++; if (campus) hits.academy++; }',
            'if (!campus)',
          ].join('\n'))
          post('applyUpkeep(operating.upkeep, sites, d)')
          post('applyHousing(operating.housing, sites)')
          post('applyHomeOrder(operating.housing, b, i, cursor)')
          post('operating.development?.post(b, i)')
          post('operating.recycling?.post(b)')
          post('operating.academy?.post(b)')
          replace('if (!environment?.post()) {', [
            'const surveyed = environment?.post();',
            'if (surveyed) globalThis.__times.sites.survey++;',
            'if (!surveyed) {',
          ].join('\n'))
          post('environment?.post()')
          after('const invoices = tasks?.invoices', [
            'const hits = globalThis.__times.sites;',
            'hits.factories += market.factories?.length ?? 0;',
            // Measure successful reads and declined attempts in this
            // diagnostic bundle only. Do not time subsequent TS decisions.
            ...[['review', 'report'], ['invoices', 'bills']].map(([plan, method]) =>
              'if (' + plan + ') { const read = ' + plan + '.' + method + '; ' +
              plan + '.' + method + ' = (...args) => { ' + start('output') +
              ' const value = read(...args); ' + end('output') +
              ' if (value) hits.' + plan + '++; return value } }'),
          ].join('\n'))
          if (source.includes('tasks?.branches')) {
            // Intercept only calls made by the actual settlement. A plan
            // computed at opening is not a payment until it passes review.
            before('const review = changed ? undefined : tasks?.review', `
              const branch = tasks?.branches, earnings = tasks?.review?.accounts;
              const checked = globalThis.__times.sites;
              if (tasks?.invoices) {
                const invoices = tasks.invoices, district = invoices.district;
                invoices.district = (...args) => {
                  const started = performance.now();
                  const done = district(...args);
                  globalThis.__times.output += performance.now() - started;
                  if (done) checked.invoices += sites.length;
                  return done;
                }
              }
              if (branch) {
                const post = branch.post;
                branch.post = (...args) => {
                  checked.branchAttempts++;
                  const done = post(...args);
                  if (done) checked.branchPosts++;
                  return done;
                }
              }
              if (earnings) {
                for (const field of ['sell', 'profit']) {
                  const read = earnings[field];
                  earnings[field] = (...args) => {
                    const done = read(...args);
                    checked[field + 'Attempts']++;
                    if (done !== undefined) checked[field + 'Posts']++;
                    return done;
                  }
                }
                const settle = earnings.settle;
                earnings.settle = (...args) => {
                  checked.factoryAttempts++;
                  const done = settle(...args);
                  if (done) checked.factoryPosts++;
                  return done;
                }
              }`)
            before('settleHousing(b, owner, quarterly, plan)', `
              if (b.households && (!district || district.sites[0] === b)) {
                globalThis.__times.sites.householdMarkets++;
                if (plan?.accepted) globalThis.__times.sites.purchases++;
              }`)
          }
        } else wrap(begin, 'setup')
        wrap('monthly?.run()', 'run')
      } else if (file === 'factoryAccounts.ts') {
        for (const [key, , condition] of rejections)
          replace(condition, '(' + condition + ' && ++globalThis.__times.sites.rejected.' + key + ')')
        return source
      } else if (file === 'regionalMaterials.ts' && source.includes('warehouses?.length === 4 * sites.length')) {
        after('if (warehouses?.length === 4 * sites.length) {', 'globalThis.__times.sites.storeChecks++;')
        after('if (i === sites.length) {', 'globalThis.__times.sites.storePosts++;')
        return source
      } else if (file === 'monthlyCapital.ts') {
        after('const contribute: Contribution = (b, project, bill, loan) => {',
          'globalThis.__times.sites.capitalChecks++;')
        before('    return own', 'globalThis.__times.sites.capitalPosts++;')
        return source
      } else if (file === 'monthlyBasics.ts') {
        after('post(market, slot, shop, invoice, allocated, sale) {',
          'globalThis.__times.sites.basicChecks++;')
        before('recordSales(shop, sale)', 'globalThis.__times.sites.basicPosts++;')
        return source
      } else if (file === 'ground.ts' && source.includes('openingLot(w, depot, i, held)')) {
        before('if (at) free = depot.opening![at + 35]',
          'globalThis.__times.sites.lotChecks++; if (at) globalThis.__times.sites.lotPosts++;')
        before('const q = prior === null ? quote(w, source, order, i, contractQuote, a) : prior',
          'globalThis.__times.sites.contractChecks++; if (prior !== null) globalThis.__times.sites.contractPosts++;')
        return source
      } else if (file === 'monthlyPorts.ts') {
        // A validated order can later be capped by the regional market.
        // Count those two decisions separately, including stale quotes.
        after('export function acceptOrders(b: Port, row: PortOrders, data: Data) {',
          'globalThis.__times.sites.stores += 40;')
        after('row.accept(i, data, k, data, k + 14)', 'globalThis.__times.sites.quotes++;')
        before('const pool = plans.get(members[0].b)?.pool', 'globalThis.__times.sites.pools++;')
        before('const share = Math.min(1, Math.max(0, pool.prices[i] - pending) / total)',
          'globalThis.__times.sites.caps++;')
        before('const k = site + i * item, p = b.plant!', 'globalThis.__times.sites.accounts++;')
        before('if (!p.made[i] && !p.inputs[i]) return k', 'globalThis.__times.sites.values++;')
        return source
      } else if (file === 'orderBook.ts' && source.includes('acceptOrders(b, row, plan)')) {
        wrap('acceptOrders(b, row, plan)', 'output')
        return source
      } else if (file === 'monthlyPopulation.ts') {
        before('const at = populationSite(plan, b, 3)', 'globalThis.__times.sites.lifeChecks++;')
        before('return row[result + 27]', 'globalThis.__times.sites.tables++;')
        before('const at = populationSite(plan, b, 4)', 'globalThis.__times.sites.ageChecks++;')
        after('d.elder = row[result + 46]', 'globalThis.__times.sites.aged++;')
        return source
      } else if (file === 'services.ts' && source.includes('m.capacity = care[k + 5]')) {
        after('const row = plan && populationSite(plan, b, 2)', 'globalThis.__times.sites.appointments += 3;')
        after('m.capacity = care[k + 5]', 'globalThis.__times.sites.visits++;')
        return source
      } else if (file === 'budget.ts' && source.includes('const schedule = forecast?.support')) {
        after('const schedule = forecast?.support',
          'globalThis.__times.sites.issuers++; if (schedule) globalThis.__times.sites.benefits++;')
        return source
      } else if (file === 'regionalProduction.ts' && source.includes('postSites(d, allocation)')) {
        // Pooled sites are written back after finishProduction. Do not charge
        // the subsequent TS warrant / project / loan settlement as a copy.
        wrap('postSites(d, allocation)', 'output')
      } else if (file === 'products.ts') {
        combined = source.includes('if (prepared.tasks) applyLearning')
        before('const block = monthly?.area(batchIndex ?? 0)', start('orders'))
        after('if (batch && block && monthly) {', end('orders') + start('input'))
        before('if (batchIndex !== undefined) return prepared', end('input'))
        after('export function finishProduction(prepared: Prepared) {', start('output'))
        const learn = combined
          ? 'if (prepared.tasks) applyLearning(sites, prepared.tasks.learning)\n  else if (!district) learnLocalProduction(b, installed(b), batch.lines)'
          : 'if (!district) learnLocalProduction(b, installed(b), batch.lines)'
        replace(learn, [end('output'), start('learn'), learn, end('learn'), start('prices')].join('\n'))
        before('batch.desk.settle(b, f, { factory, network, routine })',
          end('prices') + start('settle'))
        after('p.welfare = welfare', end('settle') + 'globalThis.__times.regions++;')
      } else return
      seen.add(file)
      return source
    },
    buildEnd(error) {
      if (!error && seen.size !== (combined ? 5 : 4)) throw Error('日次・月次の計測位置が不足しています')
    },
  }
}

function counters() {
  const sites = { total: 0, upkeep: 0, housing: 0, cities: 0, localHomes: 0, grids: 0, development: 0,
    retired: 0, recycling: 0, active: 0, academy: 0, survey: 0, factories: 0, review: 0, invoices: 0,
    rejected: Object.fromEntries(rejections.map(([key]) => [key, 0])),
    storeChecks: 0, storePosts: 0,
    capitalChecks: 0, capitalPosts: 0, basicChecks: 0, basicPosts: 0,
    lotChecks: 0, lotPosts: 0, contractChecks: 0, contractPosts: 0,
    factoryAttempts: 0, factoryPosts: 0, branchAttempts: 0, branchPosts: 0,
    sellAttempts: 0, sellPosts: 0, profitAttempts: 0, profitPosts: 0,
    stores: 0, quotes: 0, pools: 0, caps: 0, accounts: 0, values: 0,
    appointments: 0, visits: 0, issuers: 0, benefits: 0, lifeChecks: 0, tables: 0, ageChecks: 0, aged: 0,
    purchases: 0, householdMarkets: 0 }
  return { sites, shift: 0, pack: 0, compute: 0, blocks: 0, plan: 0, close: 0,
    orders: 0, setup: 0, input: 0, run: 0, output: 0, prices: 0, learn: 0, settle: 0, regions: 0 }
}

export function handoffMonth(t, total, daily) {
  const common = { day: total - t.plan - t.close, plan: t.plan, shift: t.shift }
  if (daily) {
    if (t.blocks < 30) throw Error('日次Wasmの実行日数が不足しています')
    return { ...common, blocks: t.blocks, pack: t.pack, compute: t.compute,
      apply: t.shift - t.pack - t.compute, exchange: t.shift - t.compute }
  }
  if (t.blocks) throw Error('日次TSの計測中にWasmの日次処理を検出しました')
  return { ...common, close: t.close, orders: t.orders, input: t.setup + t.input, run: t.run,
    output: t.output + t.prices, settle: t.learn + t.settle,
    exchange: t.setup + t.input + t.output + t.prices }
}

// Use two module instances for the two sets of caches. Both run the same
// monthly engine. Only the daily economy loop changes, without resident
// stock or any other zig-live callbacks. Alternate order each month.
export async function measureHandoff(bundle, bytes, saved, months = 16, warmup = 32, compare) {
  const sides = []
  try {
    for (const daily of [false, true]) {
      const sim = await import(pathToFileURL(bundle).href + '?daily=' + daily)
      const engine = sim.createEngine(bytes)
      sim.setEngine(engine)
      const utilities = daily && sim.createEngine(bytes, undefined, 'live').world.utilities
      sides.push({ sim, engine, daily, utilities, rows: [] })
    }
    let same = 0, rng = 0
    for (let i = 0; i < warmup + months; i++) {
      // Each pair begins with the very same TS-day world. Never carry a
      // rounding difference into later trials. Reload outside both clocks.
      for (const side of sides) {
        side.w = JSON.parse(saved)
        side.sim.layOutWorld(side.w)
      }
      for (const side of i % 2 ? [sides[1], sides[0]] : sides) {
        const { sim, w, utilities, daily, engine, rows } = side
        const p = engine.production
        const before = p.runs, areas = p.processed
        globalThis.__daily = utilities ? { utilities } : undefined
        const t = globalThis.__times = counters()
        const days = []
        const start = performance.now()
        for (let j = 0; j < 30; j++) {
          const { shift, pack, compute, blocks } = t
          sim.step(w)
          if (daily && t.blocks === blocks) throw Error('日次処理の欠落を検出しました')
          const duration = t.shift - shift, run = t.compute - compute
          days.push({ shift: duration, pack: t.pack - pack, compute: run, exchange: duration - run })
        }
        const total = performance.now() - start
        if (p.runs !== before + 1 || p.processed - areas !== t.regions || !t.regions)
          throw Error('月次Wasmの実行回数または書き戻し地域数が一致しません')
        if (i >= warmup) {
          const row = { ...handoffMonth(t, total, daily), days }
          if (!daily && t.sites.total) row.sites = t.sites
          rows.push(row)
        }
      }
      // Compare uninstrumented adapters on exactly the same opening save.
      // Warm both engines before recording the matched closes.
      if (compare) {
        const pair = compare(saved, i)
        if (i >= warmup) sides[0].rows.at(-1).pair = pair
      }
      saved = JSON.stringify(sides[0].w)
      if (i >= warmup) {
        if (saved === JSON.stringify(sides[1].w)) same++
        if (sides[0].w.rngState === sides[1].w.rngState) rng++
      }
    }
    return { ts: sides[0].rows, wasm: sides[1].rows, warmup, same, rng }
  } finally {
    delete globalThis.__daily
    delete globalThis.__times
  }
}

export function handoffReport(seed, { ts, wasm, warmup, same, rng }) {
  const median = (rows, key) => {
    const data = rows.map(x => x[key]).sort((a, b) => a - b)
    const mid = data.length >> 1
    return ((data[mid] + data[data.length - 1 - mid]) / 2).toFixed(3)
  }
  const dayTS = ts.flatMap(r => r.days ?? []), dayWasm = wasm.flatMap(r => r.days ?? [])
  const row = (title, key) => '| ' + title + ' | ' + median(ts, key) + ' | ' + median(wasm, key) + ' |'
  return [
    '### 日次とWasm入出力の比較　シード ' + seed,
    '',
    '本計測終了時の同じ世界から' + warmup * 30 + '日間の準備後、' + ts.length +
      '期の各項目の中央値（ms/30日）。別ビルドでの経過時間。速度判定には含めない。',
    '',
    '| 区間 | 日次TS・月次生産Wasm | 日次拠点もWasm |',
    '|---|---:|---:|',
    row('日次（決算と当番国の計画を除く）', 'day'),
    row('うち拠点の気象・電力・生活物資など', 'shift'),
    row('当番国の計画', 'plan'),
    ...[['日次の入力準備', 'pack'], ['日次の呼び出しと計算', 'compute'],
      ['日次の結果反映など', 'apply'], ['日次の入出力合計', 'exchange']]
      .map(([title, key]) => '| ' + title + ' | — | ' + median(wasm, key) + ' |'),
    ...[['月次決算全体', 'close'], ['受注と需要予測（直接記入を含む）', 'orders'],
      ['月次生産の入力準備', 'input'],
      ['月次生産の呼び出しと計算', 'run'], ['月次生産の結果反映', 'output'],
      ['月次生産の入出力合計', 'exchange'], ['習熟・決済', 'settle']]
      .map(([title, key]) => '| ' + title + ' | ' + median(ts, key) + ' | — |'),
    '',
    ...pairedReport(ts),
    ...monthlyAverageReport(ts),
    ...siteCoverage(ts),
    ...factoryReport(ts),
    ...(dayTS.length ? [
      `日ごとの拠点処理の中央値（${dayTS.length}日・ms/日）は、TS ${median(dayTS, 'shift')}、Wasm入出力 ${median(dayWasm, 'exchange')}、Wasm計算込み ${median(dayWasm, 'shift')}。月合計には突発的に重い日もすべて含めた。`,
      '',
    ] : []),
    '日次の比較は拠点処理だけを切り替えた。両側とも月次生産は月1回のWasm。月次の入出力には領域の見積もり、データ加工、拠点への結果反映を含む。設備購入と融資の記帳は習熟・決済に含む。各合計の中央値を個別に算出した。',
    `毎期、日次TS側の同一セーブから再開。30日後に世界JSONが一致したのは${same}/${ts.length}期、乱数状態は${rng}/${ts.length}期。`,
  ].join('\n')
}
// Only the dedicated 50-year A/B build has this switch. Both sides use
// the same plugin. The ordinary worker and both timed paths have no timers.
export function dailySwitch() {
  let seen = false
  return {
    name: 'bench-daily-utilities',
    enforce: 'pre',
    transform(source, id) {
      if (!id.endsWith('/src/sim/index.ts')) return
      source = dailyVariant(source)
      const anchor = 'const utilities = dailyBatch(wasm?.world)'
      if (source.split(anchor).length !== 2) throw Error('日次拠点の切替位置を確認してください')
      seen = true
      return source.replace(anchor, 'const utilities = benchUtilities') + `
let benchUtilities: ReturnType<typeof dailyBatch>
export function useDailyUtilities(utilities?: NonNullable<NonNullable<typeof wasm>['world']>['utilities']) {
  benchUtilities = utilities ? dailyBatch({ utilities }) : undefined
  return benchUtilities
}
`
    },
    buildEnd(error) {
      if (!error && !seen) throw Error('日次拠点の切替位置がありません')
    },
  }
}

function siteCoverage(rows) {
  if (!rows.length || rows.some(row => !row.sites)) return []
  const total = key => rows.reduce((n, row) => n + row.sites[key], 0)
  return [
    '日次TS側でWasmの結果を採用した延べ件数。単位の指定がない行は拠点数。所要時間の割合とは別に数える。',
    '',
    '| 工程 | 採用 | 対象 |',
    '|---|---:|---:|',
    ...[
      ['インフラと修繕', 'upkeep', 'total'],
      ['住宅と建材の一括精算', 'housing', 'total'],
      ['都市の住宅修繕', 'localHomes', 'cities'],
      ['電力網と開発', 'development', 'grids'],
      ['退役品の回収', 'recycling', 'retired'],
      ['研究所と大学', 'academy', 'active'],
      ['原料費と保守費の請求', 'invoices', 'total'],
      ['工場審査（市場別の工場数）', 'review', 'factories'],
      ['売上と製品在庫（照合した工場）', 'sellPosts', 'sellAttempts'],
      ['損益（照合した工場）', 'profitPosts', 'profitAttempts'],
      ['工場決算（照合した工場）', 'factoryPosts', 'factoryAttempts'],
      ['支店別の精算（照合した地域企業）', 'branchPosts', 'branchAttempts'],
      ['家計の購入額（市場数）', 'purchases', 'householdMarkets'],
      ['工事後の建材精算（照合した地域）', 'storePosts', 'storeChecks'],
      ['建設への出資（照合した工事）', 'capitalPosts', 'capitalChecks'],
      ['基礎施設の損益（照合した施設）', 'basicPosts', 'basicChecks'],
      ['地上取引の供出量（算定した売り手・品目）', 'lotPosts', 'lotChecks'],
      ['地上定期契約の見積もり（不成立の判定を含む）', 'contractPosts', 'contractChecks'],
      ['開場注文と価格（港・品目）', 'quotes', 'stores'],
      ['地域注文の上限（地域・注文品目）', 'caps', 'pools'],
      ['国内生産の評価（拠点・品目、ゼロを含む）', 'values', 'accounts'],
      ['医療・介護・保育（拠点・業種）', 'visits', 'appointments'],
      ['給付比率（国数）', 'benefits', 'issuers'],
      ['生命表（照合した拠点）', 'tables', 'lifeChecks'],
      ['年齢・就労年数（照合した拠点）', 'aged', 'ageChecks'],
    ].filter(([, key, target]) => rows.every(row => key in row.sites && target in row.sites))
      .map(([label, key, target]) => '| ' + label + ' | ' + total(key) + ' | ' + total(target) + ' |'),
    ...(rows.every(row => 'survey' in row.sites)
      ? ['| 鉱床と気候（月数） | ' + total('survey') + ' | ' + rows.length + ' |'] : []),
    '',
  ]
}

function factoryReport(rows) {
  if (!rows.length || rows.some(row => !row.sites?.rejected)) return []
  const declined = rows.reduce((n, { sites }) => n + sites.factoryAttempts - sites.factoryPosts, 0)
  let other = declined
  const result = rejections.map(([key, name]) => {
    const total = rows.reduce((n, { sites }) => n + sites.rejected[key], 0)
    other -= total
    return '| ' + name + ' | ' + total + ' |'
  })
  if (!Number.isSafeInteger(other) || other < 0) throw Error('工場の不採用件数が一致しません')
  return [
    '工場の最終決済をTSで行った理由。複数の条件が異なる場合は最初の1件を数える。',
    '',
    '| 最初に不一致となった項目 | 件数 |',
    '|---|---:|',
    ...result,
    '| 対象外・その他 | ' + other + ' |',
    '| 合計 | ' + declined + ' |',
    '',
  ]
}
