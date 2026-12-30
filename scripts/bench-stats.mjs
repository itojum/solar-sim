import { historyLabel } from './bench-summary.mjs'
import { householdIndex } from '../src/sim/householdIndex.ts'
import { orbitStats } from './orbit-stats.mjs'
// Read just the three world totals at a closing. No history or trade scan.
function closingValues(world) {
  const cr = world.usdPerCr ?? 1
  let realGdp = 0,
    exports = 0,
    wageArrears = 0
  for (const f of Object.values(world.factions)) {
    if (f.mergedInto) continue
    realGdp += (f.accounts?.real ?? 0) * cr
    exports += (f.accounts?.exports ?? 0) * cr
  }
  for (const b of Object.values(world.bases)) {
    if (b.unmanned || b.status === 'abandoned') continue
    for (const firm of Object.values(b.businesses ?? {}))
      wageArrears += (firm.arrears ?? 0) * cr
  }
  return { realGdp, exports, wageArrears }
}

import { companyStats } from './company-stats.mjs'

function mean(startDay, endDay, count, sum) {
  if (!count) return null
  return {
    startDay,
    endDay,
    count,
    realGdp: sum.realGdp / count,
    exports: sum.exports / count,
    wageArrears: sum.wageArrears / count,
  }
}
function totals() {
  return { realGdp: 0, exports: 0, wageArrears: 0 }
}
function add(sum, values) {
  sum.realGdp += values.realGdp
  sum.exports += values.exports
  sum.wageArrears += values.wageArrears
}

// Keep the opening balance and repeated reads of a closing out of both means.
export function closingStats(origin) {
  // Each demographic closing appends a fresh row. A dormant site can
  // retain its previous row across multiple world closings.
  const first = [],
    last = []
  const seen = new WeakSet()
  const flows = {}
  const sum = totals(),
    recent = []
  let startDay,
    endDay = 0,
    count = 0
  return {
    observe(world) {
      const day = world.day - origin
      if (world.accountsDay !== world.day || day <= endDay) return
      for (const b of Object.values(world.bases)) {
        if (b.bodyId !== 'moon' && b.bodyId !== 'mars') continue
        const row = b.demography?.recent.at(-1)
        if (!row || seen.has(row)) continue
        seen.add(row)
        const f = (flows[b.bodyId] ??= {
          births: 0,
          deaths: 0,
          war: 0,
          crisis: 0,
          incoming: 0,
          outgoing: 0,
        })
        f.births += row[0]
        f.deaths += row[1]
        f.war += row[2]
        f.crisis += row[3]
        f.incoming += row[4]
        f.outgoing += row[5]
      }
      const values = closingValues(world)
      const prices = householdIndex(world)
      if (prices) {
        const row = { day, real: values.realGdp, ...prices }
        if (first.length < 12) first.push(row)
        last.push(row)
        if (last.length > 12) last.shift()
      }
      startDay ??= day
      endDay = day
      count++
      add(sum, values)
      recent.push({ day, values })
      if (recent.length > 12) recent.shift()
    },
    growth() {
      if (first.length < 12 || last[0].day <= first[11].day) return
      const years = (last[0].day - first[0].day) / 365.2425
      const result = { years }
      for (const k of ['real', 'goods', 'broad']) {
        const average = (rows) => rows.reduce((s, r) => s + r[k], 0) / 12
        const start = average(first),
          end = average(last)
        result[k] = {
          start,
          end,
          rate: 100 * ((end / start) ** (1 / years) - 1),
        }
      }
      return result
    },
    flows() {
      return structuredClone(flows)
    },
    recent() {
      const window = totals()
      for (const entry of recent) add(window, entry.values)
      return mean(recent[0]?.day, endDay, recent.length, window)
    },
    all() {
      return mean(startDay, endDay, count, sum)
    },
  }
}

// 同じ集計を両版の世界に適用する。単位は人数・件数・%・Cr。
export function snapshot(world, year, names = {}) {
  const cr = world.usdPerCr ?? 1
  const bodies = Object.create(null)
  const arrears = Object.create(null)
  const body = (id) =>
    (bodies[id] ??= {
      name: names[id] ?? id,
      population: 0,
      inhabited: 0,
      unmanned: 0,
      abandoned: 0,
      lifeSupportLosses: 0,
      foodShortages: 0,
    })
  let force = 0,
    unemployed = 0
  const row = {
    year,
    population: 0,
    offEarth: 0,
    inhabited: 0,
    abandoned: 0,
    lifeSupportLosses: 0,
    foodShortages: 0,
    gdp: 0,
    ...closingValues(world),
    imports: 0,
    goodsImports: 0,
    merchantCash: 0,
    merchantDeficit: 0,
    closedDesks: 0,
    merchantLoans: 0,
    overdueImports: 0,
    writeOff: 0,
    bankCrises: 0,
    bodies,
    arrears,
  }
  for (const b of Object.values(world.bases)) {
    const site = body(b.bodyId)
    if (b.status === 'abandoned') {
      site.abandoned++
      row.abandoned++
      continue
    }
    if (b.unmanned) {
      site.unmanned++
      continue
    }
    row.inhabited++
    site.inhabited++
    site.population += b.population
    row.population += b.population
    if (b.bodyId !== 'earth') row.offEarth += b.population
    force += b.labor?.force ?? 0
    unemployed += b.labor?.unemployed ?? 0
    if (b.stock.food + (b.plant?.stock[31] ?? 0) < 0.25 * b.reserves.food) {
      site.foodShortages++
      row.foodShortages++
    }
    const cash = (b.merchants ?? 0) * cr
    row.merchantCash += cash
    row.merchantDeficit += Math.min(0, cash)
    if (b.businesses?.商社?.state === '閉鎖') row.closedDesks++
    for (const [name, firm] of Object.entries(b.businesses ?? {})) {
      const due = (firm.arrears ?? 0) * cr
      arrears[name] = (arrears[name] ?? 0) + due
    }
  }
  const firms = companyStats(world)
  if (firms) row.firms = firms
  row.unemploymentPct = force ? (100 * unemployed) / force : null
  for (const event of world.chronicle) {
    if (!event.text.includes('生命維持設備の停止により放棄')) continue
    body(event.bodyId ?? '不明').lifeSupportLosses++
    row.lifeSupportLosses++
  }
  for (const f of Object.values(world.factions)) {
    if (f.mergedInto) continue
    const a = f.accounts
    row.gdp += (a?.gdp ?? 0) * cr
    row.imports += (a?.imports ?? 0) * cr
    for (const period of f.tradeWindow ?? [])
      for (const basket of Object.values(period.suppliers ?? {}))
        for (const amount of Object.values(basket))
          row.goodsImports += amount * cr
    const bank = f.bank
    if (!bank) continue
    row.writeOff += bank.writeOff * cr
    if (bank.crisis) row.bankCrises++
    for (const loan of bank.book) {
      if (loan.merchant === undefined) continue
      row.merchantLoans += loan.balance * cr
      for (const draw of loan.imports ?? [])
        if (draw.late) row.overdueImports += draw.amount * cr
    }
  }
  if (world.orbitalDepots) {
    row.orbit = orbitStats(world)
    row.population += row.orbit.people
    row.offEarth += row.orbit.people
    row.inhabited += row.orbit.inhabited
    row.wageArrears += row.orbit.arrearsCr
  }
  return row
}

const money = (n) => (n / 1e12).toFixed(3)
const people = (n) => Math.round(n).toLocaleString('ja-JP')
const change = (a, b, format = String) => {
  const left = a === null ? '—' : format(a),
    right = b === null ? '—' : format(b)
  return left === right ? left : left + ' → ' + right
}
function table(header, rows) {
  return [header, header.map(() => '---'), ...rows]
    .map((row) => '| ' + row.join(' | ') + ' |')
    .join('\n')
}
const label = (s) => s.replaceAll('|', '\\|').replace(/[\r\n]/g, ' ')
export function statisticsReport(seed, base, head) {
  const pairs = base.map((a, i) => [a, head[i]])
  const metrics = [
    ['人口', 'population', people],
    ['地球外人口', 'offEarth', people],
    ['有人拠点', 'inhabited'],
    ['放棄中', 'abandoned'],
    ['生命維持停止による放棄累計', 'lifeSupportLosses'],
    ['食料不足', 'foodShortages'],
    ['名目GDP', 'gdp', money],
    ['実質GDP', 'realGdp', money],
    ['失業率（%）', 'unemploymentPct', (n) => n.toFixed(2)],
    ['輸入', 'imports', money],
    ['輸出', 'exports', money],
    ['商品輸入（12決算）', 'goodsImports', money],
    ['給与未払', 'wageArrears', money],
    ['商社残高', 'merchantCash', money],
    ['商社の負残高のみ', 'merchantDeficit', money],
    ['閉鎖商社', 'closedDesks'],
    ['商社借入', 'merchantLoans', money],
    ['輸入融資延滞', 'overdueImports', money],
    ['銀行貸倒れ（四半期）', 'writeOff', money],
    ['銀行危機国', 'bankCrises'],
  ]
  const trend = (columns) =>
    table(
      ['年', ...columns.map((c) => c[0])],
      pairs.map(([a, b]) => [
        a.year,
        ...columns.map(([, k, fmt]) => change(a[k], b[k], fmt)),
      ]),
    )
  const periods = []
  const range = (r) => r.startDay + '〜' + r.endDay
  for (const [a, b] of pairs) {
    for (const [key, title] of [
      ['recentMean', '直近12決算'],
      ['allMean', '全決算期'],
    ]) {
      if (!(key in a || key in b)) continue
      const x = a[key] ?? null,
        y = b[key] ?? null
      periods.push([
        a.year,
        title,
        change(x, y, range),
        change(x?.count ?? 0, y?.count ?? 0),
        ...['realGdp', 'exports', 'wageArrears'].map((k) =>
          change(x?.[k] ?? null, y?.[k] ?? null, money),
        ),
      ])
    }
  }
  const sites = [],
    firms = []
  for (const [a, b] of pairs) {
    for (const id of new Set([
      ...Object.keys(a.bodies),
      ...Object.keys(b.bodies),
    ])) {
      const x = a.bodies[id],
        y = b.bodies[id]
      sites.push([
        a.year,
        label(y?.name ?? x.name),
        ...[
          'population',
          'inhabited',
          'unmanned',
          'abandoned',
          'lifeSupportLosses',
          'foodShortages',
        ].map((k) =>
          change(
            x?.[k] ?? 0,
            y?.[k] ?? 0,
            k === 'population' ? people : String,
          ),
        ),
      ])
    }
    for (const key of new Set([
      ...Object.keys(a.arrears),
      ...Object.keys(b.arrears),
    ])) {
      const x = a.arrears[key] ?? 0,
        y = b.arrears[key] ?? 0
      if (x || y) firms.push([a.year, label(key), change(x, y, people)])
    }
  }
  const detail = (title, content) =>
    '<details><summary>' + title + '</summary>\n\n' + content + '\n\n</details>'
  return [
    '### シード ' + seed + ' の統計（比較元 → 変更後）',
    '金額は兆Cr。表示桁で同じ値は1つだけ表示。食料不足は目標の25%未満の有人拠点数。',
    ...pairs
      .filter(([a, b]) => a.flows || b.flows)
      .map(
        ([a, b]) =>
          'Flows ' +
          a.year +
          ' ' +
          JSON.stringify({ base: a.flows, head: b.flows }),
      ),
    ...pairs
      .filter(([a, b]) => a.orbit || b.orbit)
      .map(
        ([a, b]) =>
          'Orbit ' +
          a.year +
          ' ' +
          JSON.stringify({ base: a.orbit ?? null, head: b.orbit ?? null }),
      ),
    ...pairs
      .filter(([, b]) => b.growth)
      .map(
        ([a, b]) =>
          'Growth ' +
          b.year +
          ' ' +
          JSON.stringify({ base: a.growth, head: b.growth }),
      ),
    ...pairs
      .filter(([, b]) => b.market)
      .map(
        ([a, b]) =>
          'Market ' +
          b.year +
          ' ' +
          JSON.stringify({ base: a.market, head: b.market }),
      ),
    ...(pairs.every(([a, b]) => a.cpuUs && b.cpuUs)
      ? [table(
          ['年', '累積CPU秒（比較元）', '変更後', '累積差', '直近20年の差'],
          pairs.map(([a, b], i) => {
            const prior = pairs[i - 1]
            const ratio = (x, y) => ((y / x - 1) * 100).toFixed(2) + '%'
            return [
              a.year, (a.cpuUs / 1e6).toFixed(2), (b.cpuUs / 1e6).toFixed(2),
              ratio(a.cpuUs, b.cpuUs),
              ratio(a.cpuUs - (prior?.[0].cpuUs ?? 0), b.cpuUs - (prior?.[1].cpuUs ?? 0)),
            ]
          }),
        )]
      : []),
    ...(pairs.every(([a, b]) => a.scale && b.scale) ? [intervalReport(pairs)] : []),
    trend(metrics.slice(0, 6)),
    trend(metrics.slice(6, 12)),
    trend(metrics.slice(12, 17)),
    trend(metrics.slice(17)),
    ...pairs.filter(([, b]) => b.employment).map(([a, b]) =>
      'Employment ' + b.year + ' ' + JSON.stringify({ base: a.employment, head: b.employment })),
    ...pairs.filter(([, b]) => b.industry).map(([a, b]) =>
      "Industry " + b.year + " " + JSON.stringify({ base: a.industry, head: b.industry })),
    ...pairs
      .filter(([, b]) => b.firms)
      .map(
        ([a, b]) =>
          'Firms ' +
          b.year +
          ' ' +
          JSON.stringify({ base: a.firms, head: b.firms }),
      ),
    ...pairs
      .filter(([, b]) => b.footprint)
      .map(
        ([a, b]) =>
          'Footprint ' +
          JSON.stringify({ base: a.footprint, head: b.footprint }),
      ),
    ...(periods.length
      ? [
          '#### 世界の決算平均（兆Cr）',
          table(
            [
              '年',
              '対象',
              '決算日（開始からの日数）',
              '期数',
              '実質GDP（年率）',
              '輸出（年率）',
              '給与未払（期末残高）',
            ],
            periods,
          ),
        ]
      : []),
    detail(
      '天体別の推移',
      table(
        [
          '年',
          '天体',
          '人口',
          '有人',
          '無人',
          '放棄中',
          '生命維持停止による放棄累計',
          '食料不足',
        ],
        sites,
      ),
    ),
    detail(
      '業種別の給与未払（Cr、両版ゼロを除く）',
      firms.length ? table(['年', '業種', '未払額'], firms) : '未払なし',
    ),
  ].join('\n\n')
}

// Source maps are relative to the temporary bundle. Compare the same
// function across checkouts, retaining the path within each source tree.
export function profileReport(seed, base, head) {
  const heap = base.allocations && head.allocations
  const period = base.lateHeapDays
    ? `200年の計測後に各版を1,800日進めてCPUを計測し、続く${base.lateHeapDays}日でヒープを計測`
    : heap ? '計測後に各版を再実行' : '200年の計測後に各版を1,800日進行'
  const lines = [
    '',
    `### 負荷の内訳（シード ${seed}、${period}）`,
    '',
    'V8のサンプル時間の割合。処理と月次の内訳は呼び出し先を含み、関数は自身のみ。圏外は「—」。',
  ]
  // The same Wasm samples can be expressed relative to all steps, all
  // month-end operations or production alone. Never divide rounded shares.
  const ratio = (part, whole) => whole > 0 ? (100 * part / whole).toFixed(2) + '%' : '—'
  for (const [side, stats] of [['比較元', base], ['変更後', head]]) {
    if (!stats.closingMs?.stages) continue
    const { total, closing, production, stages, run } = stats.closingMs
    lines.push(
      '',
      `| ${side}の処理 | 進行全体比 | 月次決算全体比 | 月次生産内の割合 |`,
      '|---|---:|---:|---:|',
      `| 月次決算全体 | ${ratio(closing, total)} | 100% | — |`,
      `| 月次生産 | ${ratio(production, total)} | ${ratio(production, closing)} | 100% |`,
      `| 月次生産のWasm関連3区間 | ${ratio(stages, total)} | ${ratio(stages, closing)} | ${ratio(stages, production)} |`,
      `| うち呼び出しと実行 | ${ratio(run, total)} | ${ratio(run, closing)} | ${ratio(run, production)} |`,
      '',
      '月次決算はcloseMonth配下で、メモリ回収を除く。3区間は入力準備・呼び出しと実行・結果反映で、習熟や決済も含む。転送だけの時間や機能の移植率は表さない。',
    )
  }
  const shares = (rows = []) =>
    new Map(
      rows.map(({ name, pct }) => [
        name.replace(/ bench\/(?:base|head)\/src\//, ' src/'),
        pct + '%',
      ]),
    )
  for (const [key, label] of [
    ['phases', '処理'],
    ['branches', '月次の内訳（全体に占める割合）'],
    ['details', '地上市場・製造・地域企業・採用の内訳（全体に占める割合）'],
    ['monthlyWasm', '月次生産のWasm関連処理（全体に占める割合）'],
    ['functions', '関数'],
    ['allocations', 'ヒープ割り当て推定量の割合（回収済みを含む）'],
  ]) {
    if (key === 'allocations' && !heap) continue
    if ((key === 'details' || key === 'monthlyWasm') && !base[key]?.length && !head[key]?.length) continue
    const a = shares(base[key]),
      b = shares(head[key])
    lines.push('', `| ${label} | 比較元 | 変更後 |`, '|---|---:|---:|')
    for (const name of new Set([...a.keys(), ...b.keys()]))
      lines.push(`| ${name} | ${a.get(name) ?? '—'} | ${b.get(name) ?? '—'} |`)
  }
  for (const [label, data] of [['比較元', base], ['変更後', head]]) {
    if (!data.lines?.length) continue
    lines.push('', `| ${label}の推定ソース行 | V8の標本数 |`, '|---|---:|')
    for (const [name, ticks] of data.lines)
      lines.push(`| ${name} | ${ticks} |`)
  }
  return lines.join('\n')
}

// The last annual snapshot precedes the end of the timed run by one day.
// Keep unrounded paired totals for combining independent seed jobs.
export function statisticsRecord({ seed, pairs }, days) {
  return {
    seed,
    history: historyLabel(pairs),
    base: pairs[0][0].samples,
    head: pairs[0][1].samples,
    timing: {
      days,
      rounds: pairs.map(([a, b]) => ({ baseUs: a.cpuUs, headUs: b.cpuUs })),
    },
  }
}


// A snapshot ends on ceil(year * 365.2425), one day before the last timed step.
export function intervalReport(pairs) {
  const scale = ({ bases, firms, ships }) => [bases, firms, ships].join('/')
  const intervals = pairs.map(([a, b], i) => {
    const prior = pairs[i - 1]
    const days = Math.ceil(a.year * 365.2425) - Math.ceil((prior?.[0].year ?? 0) * 365.2425)
    return [a, b].map((row, side) => (row.cpuUs - (prior?.[side].cpuUs ?? 0)) / days / 1000)
  })
  const slowdown = intervals.at(-1).map((ms, i) => (ms / intervals[0][i]).toFixed(3))
  return table(
    ['年', '比較元 ms/日', '変更後 ms/日', '比較元 拠点/活動企業/船', '変更後 拠点/活動企業/船'],
    pairs.map(([a, b], i) => [
      a.year, ...intervals[i].map(x => x.toFixed(4)), scale(a.scale), scale(b.scale),
    ]),
  ) + '\n\n終盤÷序盤（比較元 → 変更後） ' + slowdown.join(' → ')
}
