import { upgradeResearchSave } from './researchSave'
import { solarExclusionAU } from '../orbit'
import { renewBookings } from './migrate'
import { layOutWorld } from './shapes'
import {
  createWorld,
  resources,
  step,
  techs,
  START_DAY,
  type Base,
  type World,
} from './index'
import { YEAR } from './core'
import { orbitResidents } from './bodyStats'
import { warningTracker } from './longRunWarnings'
import { worldCpi } from './cpi'
import { livingStandard } from './living'
import { recordClosing, recordSample } from '../worker/series'
import type { Save } from '../worker/types'

// 画面を使わずに長期の歴史を計算し、期間ごとの統計と異常を返す。
// `npm run simulate`（scripts/simulate.mjs）から使う。
// 出力は同じシードなら毎回同じになる。所要時間など実行ごとに変わる値は含めない。
export type Row = Record<string, unknown> & { type: string; seed: number }

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0)
const pct = (part: number, whole: number) =>
  whole ? Math.round((1000 * part) / whole) / 10 : null
const settled = (w: World) =>
  Object.values(w.bases).filter((b) => !b.unmanned && b.status !== 'abandoned')
const elapsed = (w: World) =>
  Math.round(((w.day - START_DAY) / YEAR) * 100) / 100
const sovereign = (w: World) =>
  Object.values(w.factions).filter((f) => !f.mergedInto)

const people = (list: Base[]) => Math.round(sum(list.map((b) => b.population)))

export function populationSnapshot(w: World, homes = settled(w)) {
  const population = people(homes)
  const orbitalResidents = orbitResidents(w)
  // 出発待ち・観光滞在・引き返し中も乗客名簿に残る。訪問先の visitors は同じ人。
  let manifestPopulation = 0
  for (const id in w.ships) manifestPopulation += w.ships[id].passengers
  return {
    population,
    orbitalResidents,
    manifestPopulation,
    totalPopulation: population + orbitalResidents + manifestPopulation,
  }
}

// どの歴史でも成り立つはずの条件。破れたら計算の不具合とみなす。
export function violations(w: World): string[] {
  const found: string[] = []
  const need = (ok: boolean, text: string) => {
    if (!ok) found.push(text)
  }
  // NaNはどの比較でも偽になるため、範囲の検査で同時に見つかる。
  const within = (n: number, low: number, high: number, text: string) =>
    need(n >= low && n <= high, text + ' = ' + n)
  for (const b of Object.values(w.bases)) {
    const at = b.id + ' ' + b.name + ' '
    if (b.unmanned || b.status === 'abandoned')
      within(b.population, 0, 0, at + '無人拠点の人口')
    else within(b.population, Number.MIN_VALUE, 5e9, at + '人口')
    within(b.damage, 0, 1, at + '損傷')
    need(Number.isFinite(b.weather.temp), at + '気温が有限でない')
    need(b.bodyId !== 'io' || !!b.unmanned, at + 'イオに有人拠点')
    need(
      !!b.ring ||
        !['jupiter', 'saturn', 'uranus', 'neptune'].includes(b.bodyId),
      at + '巨大惑星の本体に地上拠点',
    )
    for (const r of resources)
      // Food above a lowered target stays until it is eaten or decays.
      within(
        b.stock[r],
        0,
        r === 'food' ? Number.MAX_VALUE : b.reserves[r] * 1.01,
        at + '在庫 ' + r,
      )
  }
  for (const f of sovereign(w)) {
    const budget = f.budget
    if (!budget) continue
    const at = f.id + ' ' + f.name + ' '
    within(budget.debt, 0, Number.MAX_VALUE, at + '債務')
    within(budget.reserves, 0, Number.MAX_VALUE, at + '準備金')
    if (!budget.finance) continue
    within(
      Math.abs(sum(budget.finance.principal) - budget.debt),
      0,
      1e-8 * Math.max(1, budget.debt),
      at + '債務と投資家の保有額の差',
    )
  }
  const count = (kind: string) =>
    w.chronicle.filter((e) => e.kind === kind).length
  const wars = count('war') - count('peace')
  need(
    wars === w.wars.length,
    '開戦と講和の差 ' + wars + ' が戦争中の件数 ' + w.wars.length + ' と違う',
  )
  // 生産力や出生の調整が大きく外れたことを示す範囲。
  within(sum(settled(w).map((b) => b.population)), 4e9, 16e9, '世界人口')
  return found
}

export function simulate(
  start: number | Save,
  years: number,
  every: number,
  emit: (row: Row) => void,
  // 期間の終わりの世界を、アプリで開ける形で保存し、その場所を返す。
  store?: (save: Save, year: number) => string,
) {
  const resumed = typeof start === 'number' ? undefined : start
  const w = resumed?.world ?? createWorld(start as number)
  if (resumed) {
    layOutWorld(w)
    upgradeResearchSave(w, resumed.version)
    renewBookings(w, resumed.solarExclusionAU)
  }
  const seed = w.seed
  let series = resumed?.series ?? []
  const closings = resumed?.closings ?? []
  if (!series.length) recordSample(w, series)
  const first = Math.round(w.day - START_DAY)
  // n年目は、n×365.2425日を過ぎた最初の日。再開しても同じ日に終わるよう、
  // 開始時からの通算で数える。
  const total = Math.ceil((elapsed(w) + years) * YEAR)
  let saved: string | undefined
  const known = new Set<string>()
  const totals: Record<string, number> = {}
  const kinds = new Set<string>()
  let problems = 0
  const tracker = warningTracker(seed, emit)
  const fresh = () => ({
    reports: 0,
    deficits: 0,
    restructurings: 0,
    peakDebt: 0,
    peakShips: 0,
    trips: {} as Record<string, number>,
    beyondEarth: {} as Record<string, number>,
    event: w.chronicle.length,
  })
  let period = fresh()
  // 船IDは再発行されず、同じIDの復路や給油後の区間は前の便より後に出る。
  // 毎日文字列を組み立てず、船ごとに最後に数えた区間の出発日を覚える。
  const countedDeparture = new Map<string, number>()
  // 再開時に飛行中の船は、前の期間に数えた便なので含めない。
  if (resumed)
    for (const id in w.ships) {
      const r = w.ships[id].route
      if (r && w.day >= r.depart) countedDeparture.set(id, r.depart)
    }

  function check(year: number) {
    // 消えた船の記録は定期検査でまとめて捨てる。寄港中はIDが残る。
    for (const id of countedDeparture.keys())
      if (!w.ships[id]) countedDeparture.delete(id)
    for (const text of violations(w)) {
      // 同じ対象の同じ異常は、最初に起きた年だけ知らせる。
      const key = text.replace(/ = .*/, '')
      if (known.has(key)) continue
      known.add(key)
      problems++
      // `before` は、異常が起きる前の最後のセーブ。
      emit({ type: 'problem', seed, year, text, before: saved })
    }
  }
  function observe() {
    if (w.accountsDay === w.day)
      for (const { budget } of sovereign(w)) {
        if (!budget) continue
        period.reports++
        if (budget.balance < 0) period.deficits++
        if (budget.writeOff > 0) period.restructurings++
        if (budget.trend > 0)
          period.peakDebt = Math.max(
            period.peakDebt,
            budget.debt / budget.trend,
          )
      }
    let active = 0
    for (const id in w.ships) {
      const s = w.ships[id],
        r = s.route
      if (!r || w.day < r.depart || r.from === r.to) continue
      active++
      if (countedDeparture.get(id) === r.depart) continue
      countedDeparture.set(id, r.depart)
      const type =
        s.travel ??
        (s.returning ? 'militaryReturn' : s.trade ? 'trade' : s.kind)
      period.trips[type] = (period.trips[type] ?? 0) + 1
      if (r.from !== 'earth' && r.to !== 'earth')
        period.beyondEarth[type] = (period.beyondEarth[type] ?? 0) + 1
    }
    period.peakShips = Math.max(period.peakShips, active)
  }
  function report(year: number) {
    const all = Object.values(w.bases),
      homes = settled(w),
      states = sovereign(w)
    const gdp = sum(states.map((f) => f.accounts?.gdp ?? 0))
    const force = sum(homes.map((b) => b.labor?.force ?? 0))
    const idle = sum(homes.map((b) => b.labor?.unemployed ?? 0))
    let inhabitedColonies = 0
    let stable = 0
    for (const b of homes) {
      if (b.kind !== 'colony') continue
      inhabitedColonies++
      if (b.status === 'stable') stable++
    }
    const events: Record<string, number> = {}
    for (const e of w.chronicle.slice(period.event)) {
      events[e.kind] = (events[e.kind] ?? 0) + 1
      kinds.add(e.kind)
    }
    for (const [name, list] of [
      ['trips', period.trips],
      ['beyondEarth', period.beyondEarth],
    ] as const)
      for (const type in list)
        totals[name + '.' + type] =
          (totals[name + '.' + type] ?? 0) + list[type]
    saved = store?.(
      {
        version: 3,
        solarExclusionAU,
        preserveAccounts: true,
        techFields: techs.length,
        fraction: 0,
        world: w,
        series,
        closings,
      },
      year,
    )
    emit({
      type: 'period',
      seed,
      year,
      save: saved,
      ...populationSnapshot(w, homes),
      offEarth: people(homes.filter((b) => b.bodyId !== 'earth')),
      largestOffEarth: people(
        homes
          .filter((b) => b.bodyId !== 'earth')
          .sort((a, b) => b.population - a.population)
          .slice(0, 1),
      ),
      countries: states.length,
      bases: homes.length,
      inhabitedColonies,
      stable,
      stableColonyPct: pct(stable, inhabitedColonies),
      mines: all.filter((b) => b.unmanned && b.status !== 'abandoned').length,
      abandoned: all.filter((b) => b.status === 'abandoned').length,
      bodies: new Set(homes.map((b) => b.bodyId)).size,
      // 画面と同じく、内部の単位をCr（基準時の1米ドル相当）に直す。
      gdpCr: Math.round(gdp * (w.usdPerCr ?? 1)),
      realGdpCr: Math.round(
        sum(states.map((f) => f.accounts?.real ?? 0)) * (w.usdPerCr ?? 1),
      ),
      cpi: round(worldCpi(w)),
      living: round(livingStandard(homes)?.score),
      unemploymentPct: pct(idle, force),
      debtPct: pct(sum(states.map((f) => f.budget?.debt ?? 0)), gdp),
      peakDebtToTrendPct: pct(period.peakDebt, 1),
      deficitPct: pct(period.deficits, period.reports),
      restructurings: period.restructurings,
      tech: Object.fromEntries(
        techs.map((t) => {
          const levels = states.map((f) => f.tech[t])
          return [
            t,
            [
              round(Math.min(...levels)),
              round(sum(levels) / levels.length),
              round(Math.max(...levels)),
            ],
          ]
        }),
      ),
      peakShips: period.peakShips,
      trips: period.trips,
      beyondEarth: period.beyondEarth,
      wars: w.wars.length,
      events,
    })
    period = fresh()
  }

  const checkEvery = 360
  for (let day = first + 1; day <= total; day++) {
    step(w)
    const year = elapsed(w)
    if (w.accountsDay === w.day) {
      series = recordClosing(w, series, closings)
      tracker.observe(w, year)
    }
    observe()
    if (day % checkEvery === 0 || day === total) check(year)
    // 端数の期間も最後に出力する。
    if (
      day === total ||
      Math.floor(day / (every * YEAR)) > Math.floor((day - 1) / (every * YEAR))
    )
      report(year)
  }

  // 起きなくても不具合とは限らない。調整で歴史が単調になった兆候として知らせる。
  const missing = [
    ...['colony', 'independence', 'war', 'blockade', 'peace'].filter(
      (k) => !kinds.has(k),
    ),
    ...[
      'trips.return',
      'trips.migration',
      'trips.militaryReturn',
      'beyondEarth.trade',
    ].filter((k) => !totals[k]),
  ]
  const warnings = tracker.finish()
  emit({ type: 'summary', seed, years, problems, warnings, missing, totals })
  return problems
}
const round = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n) ? null : Math.round(n * 100) / 100
