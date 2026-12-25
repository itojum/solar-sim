import { industryNames } from '../data/industries'
import { useMarkers } from './graphMarkers'
import { LaborStats } from './LaborStats'
import { Living } from './Living'
import { Combo } from './Combo'
import { useEffect, useMemo, useRef, useState } from 'react'
import uPlot from 'uplot'
import 'uplot/dist/uPlot.min.css'
import {
  ChevronRight,
  Orbit,
  UsersRound,
  ChartNoAxesCombined,
  Factory,
  Flag,
  Swords,
} from 'lucide-react'
import type { Save } from '../worker/types'
import type { World } from '../sim/types'
import { techNames, techs, YEAR, START_DAY } from '../sim/core'
import { bodyPopulation } from '../sim/bodyStats'
import { worldCpi } from '../sim/cpi'
import { annualNote, recentNote, indicatorsFor, priceNote } from './indicators'
import { stats } from '../sim/economy'
import { entities, productSummary } from './accountData'
import { amount, date, events, FlagName, names, planets } from './common'
import './worldStats.css'

type Props = {
  averaged?: boolean
  save: Save
  years: number
  page: string
  goNation: (id: string) => void
  goBody: (id: string) => void
}
type View = Omit<Props, 'page'>
const cyan = '#60dafa',
  gold = '#ffbd73',
  green = '#65e2b7',
  pink = '#fa907e'
const format = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 3 })
const baseNote =
  'IMFの2026年世界名目GDP推計を基に、開始時の地球のGDPを約128.00兆Crに設定しています。'
const tiny = new Intl.NumberFormat('ja-JP', { maximumSignificantDigits: 4 })
const precise = (n: number) =>
  Math.abs(n) < 1 ? tiny.format(n) : format.format(n)
const compact = (v: number | null | undefined) =>
  v == null
    ? '―'
    : Math.abs(v) >= 1e16
      ? (v / 1e16).toFixed(2) + '京'
      : Math.abs(v) >= 1e12
        ? (v / 1e12).toFixed(2) + '兆'
        : Math.abs(v) < 1000
          ? precise(v)
          : amount(v)
const exact = (v: number | null | undefined) => (v == null ? '―' : precise(v))
const pct = (v: number | null | undefined) =>
  v == null ? '―' : (v > 0 ? '+' : '') + exact(v) + '%'
const cutoff = (w: World, years: number) =>
  years ? w.day - years * YEAR : -Infinity
const sum = (record?: Record<string, number>, offEarth = false) => {
  if (!record) return null
  let n = 0
  for (const key in record) if (!offEarth || key !== 'earth') n += record[key]
  return n
}
const growth = (n: number | null, p?: number | null) =>
  n != null && p != null && p > 0 ? 100 * (n / p - 1) : null

// Retain a lookback before the visible interval. A moving index keeps annual
// comparisons linear, including sparse years and intervention-day samples.
function history(save: Save, years: number, offEarth: boolean) {
  const w = save.world,
    start = cutoff(w, years)
  const rows: { day: number; pop: number | null; deltaPop: number | null }[] =
    []
  let prev = 0
  function append(day: number, pop: number | null) {
    if (day <= (rows.at(-1)?.day ?? -Infinity)) return
    const target = day - YEAR
    while (
      prev + 1 < rows.length &&
      Math.abs(rows[prev + 1].day - target) <= Math.abs(rows[prev].day - target)
    )
      prev++
    const prior =
      rows[prev] && Math.abs(rows[prev].day - target) <= 32 ? rows[prev] : null
    rows.push({ day, pop, deltaPop: growth(pop, prior?.pop) })
  }
  for (const s of save.series) {
    if (s.day < start - YEAR - 32 || s.day >= w.day) continue
    const residents =
      sum(s.population, offEarth) ??
      (!offEarth && Object.keys(s.data).length
        ? Object.values(s.data).reduce((n, v) => n + v[0], 0)
        : null)
    append(s.day, residents)
  }
  append(w.day, sum(bodyPopulation(w), offEarth))
  return rows.filter((r) => r.day >= start)
}
const percentage = (n?: number) => (n == null ? null : 100 * n)
function economics(save: Save, years: number, off: boolean, averaged: boolean) {
  const w = save.world,
    rate = w.usdPerCr ?? 1
  let nominal = 0,
    real = 0
  for (const key in w.bodyAccounts) {
    if (off && key === 'earth') continue
    nominal += w.bodyAccounts[key].gdp
    real += w.bodyAccounts[key].real
  }
  const report = indicatorsFor(
    save,
    (s) => ({
      nominal: sum(s.gdp?.body, off),
      real: sum(s.realGdp?.body, off),
      cpi: s.cpi?.[off ? 'offEarth' : 'world'] ?? null,
    }),
    {
      nominal: w.bodyAccounts ? nominal : null,
      real: w.bodyAccounts ? real : null,
      cpi: worldCpi(w, off) ?? null,
    },
    averaged,
    years,
  )
  const convert = (point: (typeof report.points)[number]) => ({
    day: point.day,
    gdp: point.nominal != null ? point.nominal * rate : null,
    real: point.real != null ? point.real * rate : null,
    cpi: point.cpi,
    deflator: point.deflator ?? null,
    deltaGDP: percentage(point.nominalGrowth),
    deltaReal: percentage(point.growth),
    inflation: percentage(point.inflation),
  })
  return { latest: convert(report), rows: report.points.map(convert) }
}
type Row = { day: number } & Partial<
  ReturnType<typeof history>[number] &
    ReturnType<typeof economics>['latest'] & { trade: number | null }
>
const prices = [
  ['cpi', '消費者物価指数（CPI）', cyan],
  ['deflator', 'GDPデフレーター', gold],
] as const
const inflation = [['inflation', 'インフレ率', cyan]] as const
const tradeLines = [['trade', '国際貿易額', gold]] as const
type Field = Exclude<keyof Row, 'day'>
const population = [['pop', '居住人口', cyan]] as const
const economy = [
  ['gdp', '名目', gold],
  ['real', '実質', green],
] as const
const popChange = [['deltaPop', '居住人口', cyan]] as const
const gdpChange = [
  ['deltaGDP', '名目成長率', gold],
  ['deltaReal', '実質成長率', green],
] as const
function Shares({
  w,
  goNation,
  nominal,
}: {
  w: World
  goNation: Props['goNation']
  nominal: boolean
}) {
  const data = entities(w, 'nation')
    .map((r) => ({
      id: r.id,
      value: nominal ? (r.ledger?.gdp ?? 0) : r.population,
    }))
    .sort((a, b) => b.value - a.value)
  const total = data.reduce((sum, d) => sum + d.value, 0)
  if (total <= 0 || data.some((d) => d.value < 0)) return null
  let end = 0
  const stops: string[] = []
  for (const { id, value } of data) {
    const start = end
    end += (100 * value) / total
    stops.push(w.factions[id].color + ' ' + start + '% ' + end + '%')
  }
  const ring = stops.join(',')
  return (
    <div className="wsShare">
      <div
        className="wsRing"
        style={{ background: 'conic-gradient(' + ring + ')' }}
      >
        <span>
          {nominal ? '名目GDP' : '居住人口'}
          <br />
          国家別構成
        </span>
      </div>
      <div className="wsTop">
        {data.slice(0, 4).map((d) => (
          <button key={d.id} onClick={() => goNation(d.id)}>
            <FlagName f={w.factions[d.id]} />
            <b>{((d.value / total) * 100).toFixed(1)}%</b>
          </button>
        ))}
        {data.length > 4 && (
          <span>
            その他{' '}
            <b>
              {(
                (100 * data.slice(4).reduce((v, d) => v + d.value, 0)) /
                total
              ).toFixed(1)}
              %
            </b>
          </span>
        )}
      </div>
    </div>
  )
}

function Graph({
  rows,
  lines,
  title,
  rate,
}: {
  rows: Row[]
  lines: readonly (readonly [Field, string, string])[]
  title: string
  rate: boolean
}) {
  const node = useRef<HTMLDivElement>(null)
  const [hover, select] = useState<number>()
  const point: Row | undefined = rows[hover ?? -1] ?? rows.at(-1)
  const ready = useMemo(
    () =>
      rows.filter((r) => lines.some(([field]) => r[field] != null)).length > 1,
    [rows, lines],
  )
  const historyPlugins = useMarkers()
  useEffect(() => {
    const el = node.current
    if (!el || !ready) return
    const axis = {
      stroke: '#a7bed3',
      font: '12px sans-serif',
      ticks: { show: false },
      grid: { stroke: '#25384c', width: 1 },
    }
    const size = () => ({ width: el.clientWidth, height: el.clientHeight })
    const plot = new uPlot(
      {
        plugins: historyPlugins,
        ...size(),
        legend: { show: false },
        scales: { x: { time: false } },
        axes: [
          { ...axis, space: 98, values: (_, xs) => xs.map((x) => date(x)) },
          {
            ...axis,
            size: 98,
            space: 44,
            values: (_, ys) => {
              const strings = ys.map((y) =>
                rate ? exact(y) + '%' : compact(y),
              )
              if (new Set(strings).size === ys.length) return strings
              const max = Math.max(...ys.map(Math.abs))
              const scale =
                max >= 1e12 ? 1e12 : max >= 1e8 ? 1e8 : max >= 1e4 ? 1e4 : 1
              const suffix = rate
                ? '%'
                : scale === 1e12
                  ? '兆'
                  : scale === 1e8
                    ? '億'
                    : scale === 1e4
                      ? '万'
                      : ''
              return ys.map((y) => Number((y / scale).toPrecision(9)) + suffix)
            },
          },
        ],
        cursor: { drag: { x: false, y: false }, points: { size: 6 } },
        series: [
          {},
          ...lines.map(([, label, stroke]) => ({
            label,
            stroke,
            width: 2,
            points: { show: rows.length < 5, size: 5 },
          })),
        ],
        hooks: { setCursor: [(p) => select(p.cursor.idx ?? undefined)] },
      },
      [
        rows.map((r) => r.day),
        ...lines.map(([field]) => rows.map((r) => r[field] ?? null)),
      ],
      el,
    )
    const observer = new ResizeObserver(() => plot.setSize(size()))
    observer.observe(el)
    return () => {
      observer.disconnect()
      plot.destroy()
    }
  }, [historyPlugins, rows, lines, rate, ready])
  return (
    <section className="wsGraph">
      <div className="wsHeading">
        <b>{title}</b>
        {point && <time>{date(point.day)}</time>}
      </div>
      <div className="wsLegend">
        {lines.map(([field, label, c]) => (
          <span key={field} style={{ color: c }}>
            {label}{' '}
            <strong>
              {!point
                ? '―'
                : rate
                  ? pct(point[field])
                  : point[field] == null
                    ? '―'
                    : exact(point[field])}
            </strong>
          </span>
        ))}
      </div>
      {ready ? (
        <div ref={node} className="an-chart" aria-label={title} />
      ) : (
        <div className="wsWaiting">
          <small>
            {rate
              ? '約1年前と比較できる記録が2点そろうと推移を表示します。'
              : lines === tradeLines
                ? '30日ごとに国際貿易額を集計し、2点目から推移を表示します。'
                : lines === economy
                  ? '30日ごとにGDPを集計し、2点目から推移を表示します。'
                  : lines === prices
                    ? '物価の記録が2回分そろうと推移を表示します。'
                    : '次の記録から人口の変化を表示します。'}
          </small>
        </div>
      )}
    </section>
  )
}
type Scope = 'nation' | 'body'
const keys = [
  'population',
  'nominal',
  'real',
  'perCapita',
  'bases',
  'output',
  'exports',
] as const
const labels = [
  '居住人口',
  '名目GDP',
  '実質GDP',
  '1人当たり名目GDP',
  '稼働拠点',
  '日産量',
  '輸出額',
]
function ranking(w: World, scope: Scope) {
  return entities(w, scope)
    .filter((row) => scope !== 'nation' || !w.factions[row.id]?.mergedInto)
    .map((row) => {
      const bases = row.bases.filter((b) => b.status !== 'abandoned')
      const { population, ledger } = row
      const rate = w.usdPerCr ?? 1,
        denominator = ledger?.residents ?? population
      return {
        id: row.id,
        name: row.name,
        population,
        nominal: ledger && ledger.gdp * rate,
        real: ledger?.real != null ? ledger.real * rate : undefined,
        perCapita:
          ledger && denominator ? (ledger.gdp * rate) / denominator : undefined,
        bases: bases.length,
        output: bases.reduce((a, b) => a + b.production, 0),
        exports: ledger && ledger.exports * rate,
      }
    })
}
function Leaderboard({
  save,
  goNation,
  goBody,
  scope,
  index,
  short = false,
}: View & { scope: Scope; index: number; short?: boolean }) {
  const w = save.world,
    nation = scope === 'nation',
    field = keys[index]
  const rows = useMemo(() => ranking(w, scope), [w, scope])
  const sorted = [...rows].sort(
    (a, b) =>
      (b[field] ?? -Infinity) - (a[field] ?? -Infinity) ||
      b.population - a.population,
  )
  const peak = Math.max(1e-12, ...rows.map((r) => Math.abs(r[field] ?? 0)))
  const selected = short ? sorted.slice(0, 5) : sorted
  const unit =
    index === 0 ? '人' : index === 4 ? '拠点' : index === 5 ? ' / 日' : ' Cr'
  return (
    <section className="wsRank">
      <div className="wsHeading">
        <b>
          {nation ? '国家' : '天体'}別 {labels[index]}
        </b>
        <span>
          {short ? '上位' + selected.length + '件' : '全' + rows.length + '件'}
        </span>
      </div>
      {!rows.some((row) => row[field] != null) && (
        <p className="an-note">この指標は初回のGDP集計後に表示します。</p>
      )}
      {selected.map((row, i) => {
        const value = row[field]
        return (
          <button
            key={row.id}
            onClick={() => (nation ? goNation : goBody)(row.id)}
          >
            <small>{value == null ? '―' : i + 1}</small>
            {nation ? (
              <FlagName f={w.factions[row.id]} />
            ) : (
              <span>{row.name}</span>
            )}
            <span className="an-track">
              <span
                style={{
                  width: (100 * Math.abs(value ?? 0)) / peak + '%',
                  background:
                    (value ?? 0) < 0
                      ? pink
                      : nation
                        ? w.factions[row.id].color
                        : cyan,
                }}
              />
            </span>
            <b title={exact(value)}>
              {index === 3 && value != null && Math.abs(value) < 1e6
                ? exact(value)
                : compact(value)}
              {value != null && unit}
            </b>
            <ChevronRight size={14} />
          </button>
        )
      })}
    </section>
  )
}
function IndustryMix({ save, years }: { save: Save; years: number }) {
  const start = cutoff(save.world, years)
  const points = save.series.filter((s) => s.mix && s.day >= start)
  const colors = [
    '#94d58b',
    '#ae98e5',
    '#78caf8',
    '#4a8dea',
    '#fdc48a',
    '#2dcab0',
    '#80e5f6',
    '#ef809a',
    '#e8ce62',
    '#be7cba',
    '#e59159',
    '#869ba8',
  ]
  const last = points.at(-1)
  if (!last) return null
  const rows = points.filter(
    (s, i) => i % Math.max(1, Math.ceil(points.length / 6)) === 0 || s === last,
  )
  const negative = (mix: number[]) =>
    mix.reduce((n, v) => n + Math.max(0, -v), 0)
  const margin = Math.max(...rows.map((s) => negative(s.mix!)))
  const scale = 100 / (100 + 2 * margin)
  return (
    <section
      style={{ padding: '18px 20px', background: '#0d1e2e', margin: '14px 0' }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          gap: 12,
          flexWrap: 'wrap',
        }}
      >
        <strong
          title="施設の実質生産額から中間投入を控除した額です。左側の薄い帯は負の寄与を示します。"
          tabIndex={0}
        >
          産業別の実質付加価値構成
        </strong>
        <a
          style={{ color: cyan }}
          href="./reports/economy42.html"
          target="_blank"
          rel="noreferrer"
        >
          200年間の比較を見る ↗
        </a>
      </div>
      <p className="an-note">
        太陽系全体・各決算時点。下の凡例は{date(last.day)}の構成比です。
      </p>
      {rows.map((s) => (
        <div
          key={s.day}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            marginBottom: 7,
            fontSize: 13,
          }}
        >
          <span style={{ width: 96 }}>{date(s.day)}</span>
          <div style={{ display: 'flex', flex: 1 }}>
            <span
              style={{ width: (margin - negative(s.mix!)) * scale + '%' }}
            />
            {s.mix!.map((v, i) => (
              <span
                key={i}
                title={industryNames[i] + ' ' + v.toFixed(1) + '%'}
                style={{
                  order: v < 0 ? 0 : 1,
                  opacity: v < 0 ? 0.55 : 1,
                  width: Math.abs(v) * scale + '%',
                  background: colors[i],
                  height: 16,
                }}
              />
            ))}
          </div>
        </div>
      ))}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit,minmax(185px,1fr))',
          gap: 8,
          marginTop: 15,
          fontSize: 13,
        }}
      >
        {last.mix!.map((v, i) => (
          <span key={i}>
            <b style={{ color: colors[i] }}>■</b> {industryNames[i]}　
            {v.toFixed(1)}%
          </span>
        ))}
      </div>
    </section>
  )
}

function Overview(props: View & { charts: boolean }) {
  const { save, charts } = props,
    years = charts ? props.years : 1,
    w = save.world
  const [off, without] = useState(false),
    [rate, asRate] = useState(false)
  const rows = useMemo(() => history(save, years, off), [save, years, off])
  const macro = useMemo(
    () => economics(save, charts ? years : 2, off, !!props.averaged),
    [save, charts, years, off, props.averaged],
  )
  const now = { ...rows.at(-1)!, ...macro.latest }
  const denominator = useMemo(() => {
    if (charts || !w.bodyAccounts) return now.pop
    const current = bodyPopulation(w)
    return Object.entries(w.bodyAccounts).reduce(
      (n, [id, a]) =>
        off && id === 'earth' ? n : n + (a.residents ?? current[id] ?? 0),
      0,
    )
  }, [w, off, charts, now.pop])
  const bases = Object.values(w.bases).filter(
    (b) => b.status !== 'abandoned' && (!off || b.bodyId !== 'earth'),
  )
  const bodies = new Set(bases.map((b) => b.bodyId)).size
  const nations = new Set(bases.map((b) => b.ownerId)).size
  return (
    <>
      <div className="an-tools">
        <div className="an-switch">
          {['太陽系全体', '地球を除く'].map((t, i) => (
            <button
              key={t}
              aria-pressed={off === !!i}
              onClick={() => without(!!i)}
            >
              {t}
            </button>
          ))}
        </div>
        {charts && (
          <div className="an-switch">
            {['実数', '前年比'].map((t, i) => (
              <button
                key={t}
                aria-pressed={rate === !!i}
                onClick={() => asRate(!!i)}
              >
                {t}
              </button>
            ))}
          </div>
        )}
        <time>{date(w.day)}</time>
      </div>
      {!charts && <Living bases={bases} rate={w.usdPerCr ?? 1} />}
      {!charts && (
        <div className="wsTiles wsPeople">
          {(
            [
              [UsersRound, '居住人口', compact(now.pop) + ' 人', now.deltaPop],
              [
                ChartNoAxesCombined,
                '名目GDP',
                compact(now.gdp) + ' Cr',
                now.deltaGDP == null
                  ? '名目成長率 未集計'
                  : '名目成長率 ' + pct(now.deltaGDP),
              ],
              [
                ChartNoAxesCombined,
                '実質GDP',
                compact(now.real) + ' Cr',
                now.deltaReal == null
                  ? '実質成長率 未集計'
                  : '実質成長率 ' + pct(now.deltaReal),
              ],
              [
                UsersRound,
                '1人当たり名目GDP',
                denominator && now.gdp != null
                  ? exact(now.gdp / denominator) + ' Cr'
                  : '―',
                '年換算',
              ],
              [Orbit, '稼働拠点', bases.length + ' 拠点', bodies + ' 天体'],
              [
                Flag,
                '拠点保有国',
                nations + ' か国',
                off ? '地球外' : '太陽系全体',
              ],
            ] as const
          ).map(([Icon, title, value, change]) => (
            <div key={title}>
              <span>
                <Icon size={15} />
                {title}
              </span>
              <b>{value}</b>
              <small
                style={{
                  color:
                    typeof change === 'number'
                      ? change < 0
                        ? pink
                        : green
                      : undefined,
                }}
              >
                {typeof change === 'string' ? change : '前年比 ' + pct(change)}
              </small>
            </div>
          ))}
        </div>
      )}
      {!charts && (
        <div className="wsTiles wsPrices">
          <div>
            <span>消費者物価指数（CPI）</span>
            <b>{compact(now.cpi)}</b>
            <small>2026年の地球＝100</small>
          </div>
          <div>
            <span>インフレ率</span>
            <b>{now.inflation == null ? '未集計' : pct(now.inflation)}</b>
            <small>CPIの前年比</small>
          </div>
          <div>
            <span>GDPデフレーター</span>
            <b>{compact(now.deflator)}</b>
            <small>名目GDP ÷ 実質GDP × 100</small>
          </div>
        </div>
      )}
      {charts ? (
        <div className="wsPair" key={[off, rate, years].join('-')}>
          <Graph
            rows={rows}
            rate={rate}
            lines={rate ? popChange : population}
            title={rate ? '人口増加率（前年比）' : '人口の推移（人）'}
          />
          <Graph
            rows={macro.rows}
            rate={rate}
            lines={rate ? gdpChange : economy}
            title={rate ? 'GDP成長率（前年比）' : 'GDPの推移（年換算・Cr）'}
          />
          <Graph
            rows={macro.rows}
            rate={false}
            lines={prices}
            title="物価指数（2026年＝100）"
          />
          <Graph
            rows={macro.rows}
            rate={true}
            lines={inflation}
            title="インフレ率（前年比）"
          />
        </div>
      ) : (
        !off && (
          <div className="wsPair wsOverviewShares">
            <Shares w={w} goNation={props.goNation} nominal={false} />
            <Shares w={w} goNation={props.goNation} nominal />
          </div>
        )
      )}
      {charts && !off && <IndustryMix save={save} years={years} />}
      <p className="an-note">
        人口は軌道拠点を含む居住者数です。GDPは30日分の付加価値を年換算します。実質額は財と8種のサービスを世界の前年の平均価格で（連鎖方式）、研究・大学支出を各拠点のCPIで評価します。人口は約1年前の記録と比較します。
        {props.averaged ? annualNote : recentNote}
        {priceNote}
        {baseNote}
      </p>
      {charts ? null : !off ? (
        <div className="wsPair">
          <Leaderboard
            {...props}
            scope="nation"
            index={now.gdp == null ? 0 : 1}
            short
          />
          <Leaderboard {...props} scope="body" index={0} short />
        </div>
      ) : (
        <div className="wsBodyLinks">
          {Array.from(new Set(bases.map((b) => b.bodyId)), (id) => (
            <button
              key={id}
              className="an-action"
              onClick={() => props.goBody(id)}
            >
              {names[id]} <ChevronRight size={14} />
            </button>
          ))}
        </div>
      )}
    </>
  )
}
function Rankings(props: View) {
  const [index, pick] = useState(0)
  return (
    <>
      <div className="an-tools">
        <label>
          順位の指標
          <Combo
            aria-label="順位の指標"
            value={index}
            onChange={(e) => pick(Number(e.target.value))}
          >
            {labels.map((label, i) => (
              <option value={i} key={label}>
                {label}
              </option>
            ))}
          </Combo>
        </label>
        <span>行を選択すると対象の詳細を開きます</span>
      </div>
      <div className="wsPair">
        <Leaderboard {...props} scope="nation" index={index} />
        <Leaderboard {...props} scope="body" index={index} />
      </div>
      <p className="an-note">
        GDPと輸出額は年換算額（Cr）です。1人当たりの値は決算時の居住人口で算出し、未記録の場合は現在の人口を用います。赤い棒はマイナスを表します。
        {baseNote}
      </p>
    </>
  )
}

function Production(props: View) {
  const w = props.save.world
  const [trade, show] = useState(true)
  const money = (v: number) => compact(v * (w.usdPerCr ?? 1))
  const { items, industry, turnover, gross, customs, added } = useMemo(() => {
    const summary = productSummary(Object.values(w.bases))
    let turnover = 0,
      gross = 0,
      customs = 0,
      added = 0
    for (const f of Object.values(w.factions)) {
      const a = f.accounts
      if (!a) continue
      turnover += a.exports
      gross += a.gross
      customs += a.customs
      added += a.gdp
      for (const p of summary.items) p.exports += a.outgoing[p.id] ?? 0
    }
    return { ...summary, turnover, gross, customs, added }
  }, [w])
  if (w.accountsDay === undefined || w.accountsDay === START_DAY)
    return (
      <>
        <p className="an-note">
          {w.accountsDay === START_DAY && (
            <>
              開始時の推計は総生産額 {money(gross)} Cr、中間投入額{' '}
              {money(gross - added)} Cr（年換算）です。
            </>
          )}{' '}
          初回の30日分の生産と取引を集計後、産業・品目別の内訳を表示します。
        </p>
        <div className="wsPair">
          <Leaderboard {...props} scope="nation" index={5} />
          <Leaderboard {...props} scope="body" index={5} />
        </div>
      </>
    )
  const value = (p: (typeof items)[number]) => (trade ? p.exports : p.gross)
  const sorted = [...items].sort((a, b) => value(b) - value(a))
  const max = value(sorted[0]) || 1
  return (
    <>
      <div className="an-tools">
        <strong>
          <Factory size={17} /> 太陽系の生産と国際貿易
        </strong>
        <span>選択期間・年換算額（Cr）</span>
        <time>{date(w.accountsDay)} 集計</time>
      </div>
      <div className="wsTiles">
        {[
          ['総生産額', gross],
          ['中間投入額', gross - added],
          ['名目付加価値', added],
          ['国際貿易額', turnover],
          ['関税収入', customs],
        ].map(([title, n]) => (
          <div key={title}>
            <span>{title}</span>
            <b>{money(Number(n))}</b>
          </div>
        ))}
      </div>
      <div className="wsPair">
        <section>
          <div className="wsHeading">
            <b>産業別の生産額と付加価値</b>
          </div>
          <div className="an-scroll wsScroll">
            <table>
              <thead>
                <tr>
                  <th>産業</th>
                  <th>生産額</th>
                  <th>中間投入額</th>
                  <th>付加価値</th>
                </tr>
              </thead>
              <tbody>
                {industry.map((g) => (
                  <tr key={g.name}>
                    <td>{g.name}</td>
                    <td>{money(g.gross)}</td>
                    <td>{money(g.cost)}</td>
                    <td style={{ color: g.added < 0 ? pink : green }}>
                      {money(g.added)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <section>
          <div className="wsHeading">
            <b>品目別順位</b>
            <div className="an-switch">
              {['国際貿易額', '生産額'].map((t, i) => (
                <button
                  key={t}
                  aria-pressed={trade === !i}
                  onClick={() => show(!i)}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>
          <div className="an-scroll wsScroll">
            <table>
              <thead>
                <tr>
                  <th>品目</th>
                  <th>規模</th>
                  <th>{trade ? '国際貿易額' : '生産額'}</th>
                  <th>生産量 / 30日</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((p) => (
                  <tr key={p.id}>
                    <td>{p.name}</td>
                    <td>
                      <span className="an-track">
                        <span
                          style={{
                            width: (100 * value(p)) / max + '%',
                            background: trade ? gold : cyan,
                          }}
                        />
                      </span>
                    </td>
                    <td>{money(value(p))}</td>
                    <td>{compact(p.made)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
      <p className="an-note">
        生産と貿易の内訳はゲーム内通貨（Cr）で表示しています。国際貿易額は各国の輸出額の合計です。輸入額と関税は加算せず、同じ取引を1回だけ数えます。
      </p>
      <div className="wsPair">
        <Leaderboard {...props} scope="nation" index={6} short />
        <Leaderboard {...props} scope="body" index={6} short />
      </div>
    </>
  )
}
function Relations({
  save,
  years,
  goNation,
  goBody,
  detail,
}: View & { detail: boolean }) {
  const w = save.world
  const [filter, pick] = useState('all')
  const [page, move] = useState(0)
  const entries = useMemo(() => {
    const start = cutoff(w, years)
    return w.chronicle
      .filter(
        (e) =>
          e.day >= start &&
          ['war', 'peace', 'capture', 'blockade', 'independence'].includes(
            e.kind,
          ),
      )
      .reverse()
  }, [w, years])
  const rows =
    filter === 'all' ? entries : entries.filter((e) => e.kind === filter)
  const factions = useMemo(
    () =>
      Object.values(w.factions)
        .filter((f) => !f.mergedInto)
        .map((f) => ({ f, metrics: stats(w, f.id) }))
        .sort((a, b) => b.metrics[2] - a.metrics[2]),
    [w],
  )
  const size = 24,
    last = Math.max(0, Math.ceil(rows.length / size) - 1)
  const current = Math.min(last, page)
  const nation = (id: string) =>
    w.factions[id] && (
      <button onClick={() => goNation(id)}>
        <FlagName f={w.factions[id]} />
      </button>
    )
  return (
    <>
      {detail && (
        <>
          <div className="an-tools">
            <strong>
              <Swords size={17} /> 紛争と独立
            </strong>
            <span>{years ? '直近' + years + '年間' : '全期間'}の記録</span>
          </div>
          <div className="wsTiles">
            <div>
              <span>交戦中</span>
              <b style={{ color: pink }}>{w.wars.length} 件</b>
            </div>
            {(['war', 'peace', 'capture', 'independence'] as const).map(
              (kind) => (
                <div key={kind}>
                  <span>{events[kind][0]}</span>
                  <b>{entries.filter((e) => e.kind === kind).length} 件</b>
                </div>
              ),
            )}
          </div>
        </>
      )}
      {detail && w.wars.length > 0 && (
        <div className="an-scroll">
          <table>
            <thead>
              <tr>
                <th>開戦日</th>
                <th>攻撃側</th>
                <th>防衛側</th>
                <th>目的地</th>
                <th>原因</th>
                <th>補給</th>
                <th>包囲進捗</th>
              </tr>
            </thead>
            <tbody>
              {w.wars.map((s) => {
                const b = w.bases[s.targetId]
                return (
                  <tr key={s.shipId}>
                    <td>{date(s.started)}</td>
                    <td>{nation(s.attacker)}</td>
                    <td>{nation(s.defender)}</td>
                    <td>
                      {b && (
                        <button onClick={() => goBody(b.bodyId)}>
                          {names[b.bodyId]}・{b.name}
                        </button>
                      )}
                    </td>
                    <td>{s.cause}</td>
                    <td>{Math.round(s.supply)}%</td>
                    <td>{Math.round(s.siege)}%</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {detail && (
        <section className="wsHistory">
          <div className="wsHeading">
            <b>開戦・講和と独立の記録</b>
            <Combo
              aria-label="出来事の種類"
              value={filter}
              onChange={(e) => {
                pick(e.target.value)
                move(0)
              }}
            >
              <option value="all">すべて</option>
              {(
                ['war', 'blockade', 'capture', 'peace', 'independence'] as const
              ).map((t) => (
                <option key={t} value={t}>
                  {events[t][0]}
                </option>
              ))}
            </Combo>
          </div>
          <div className="wsScroll">
            {rows.length === 0 && (
              <p className="an-note">指定期間の記録はありません。</p>
            )}
            {rows.slice(current * size, (current + 1) * size).map((e, i) => (
              <div className="wsRecord" key={i}>
                <time>{date(e.day)}</time>
                <span style={{ color: events[e.kind][2] }}>
                  {events[e.kind][0]}
                </span>
                <span>{e.text}</span>
                {e.bodyId && (
                  <button onClick={() => goBody(e.bodyId!)}>
                    {names[e.bodyId]} <ChevronRight size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
          {last > 0 && (
            <div className="an-tools">
              <button
                className="an-action"
                disabled={!current}
                onClick={() => move(current - 1)}
              >
                前へ
              </button>
              {current + 1} / {last + 1}
              <button
                className="an-action"
                disabled={current >= last}
                onClick={() => move(current + 1)}
              >
                次へ
              </button>
            </div>
          )}
        </section>
      )}
      {!detail && (
        <section>
          <div className="wsHeading">
            <b>技術水準と軍事力</b>
            <span>各分野の最高レベルは5</span>
          </div>
          <div className="an-scroll wsScroll">
            <table className="wsTech">
              <thead>
                <tr>
                  <th>国家</th>
                  <th>技術合計</th>
                  <th>軍事力</th>
                  {techs.map((t) => (
                    <th key={t}>{techNames[t]}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {factions.map(({ f, metrics }) => (
                  <tr key={f.id}>
                    <td>{nation(f.id)}</td>
                    <td>
                      {metrics[2]} / {5 * techs.length}
                    </td>
                    <td>{compact(metrics[3])}</td>
                    {techs.map((t) => (
                      <td key={t}>
                        <span
                          style={{
                            backgroundColor:
                              'rgba(48,181,218,' + (f.tech[t] - 1) * 0.13 + ')',
                          }}
                        >
                          {f.tech[t]}
                        </span>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  )
}

// The same transaction is indexed by nation, settlement and body. Aggregating
// one axis only keeps transfers and historical changes of ownership consistent.
function TradeHistory({ save, years }: View) {
  const rows = useMemo(() => {
    const w = save.world,
      start = cutoff(w, years),
      rate = w.usdPerCr ?? 1
    const result: Row[] = []
    for (const sample of save.series) {
      if (
        sample.day === START_DAY ||
        sample.day < start ||
        sample.day <= (result.at(-1)?.day ?? -Infinity)
      )
        continue
      let total: number | null = null
      if (sample.trade)
        for (const id of planets) {
          const pair = sample.trade[id]
          if (pair) total = (total ?? 0) + pair[0]
        }
      result.push({
        day: sample.day,
        trade: total == null ? null : total * rate,
      })
    }
    if (
      w.bodyAccounts &&
      w.accountsDay != null &&
      w.accountsDay > START_DAY &&
      w.accountsDay > (result.at(-1)?.day ?? -Infinity) &&
      w.accountsDay >= start
    ) {
      result.push({
        day: w.accountsDay,
        trade:
          Object.values(w.bodyAccounts).reduce((n, a) => n + a.exports, 0) *
          rate,
      })
    }
    return result.length ? result : [{ day: w.day, trade: null }]
  }, [save, years])
  return (
    <>
      <Graph
        rows={rows}
        lines={tradeLines}
        rate={false}
        title="国際貿易額の推移（年換算・Cr）"
      />
      <p className="an-note">
        各天体の国際輸出額を合計します。輸入額や関税は加算せず、1回の取引を一度だけ数えます。
      </p>
    </>
  )
}

function WorldLabor({ save, years, page }: Props) {
  const detail = page === '雇用・賃金'
  const aggregate = useMemo<Save>(() => {
    const start = cutoff(save.world, years)
    const series: Save['series'] = []
    if (!detail)
      for (const s of save.series) {
        if (!s.labor || s.day < start) continue
        const sum: [
          number,
          number,
          number,
          number,
          number,
          number,
          number?,
          number?,
        ] = [0, 0, 0, 0, 0, 0]
        let recorded = false
        for (const id of planets) {
          const v = s.labor[id]
          if (!v) continue
          recorded = true
          sum[0] += v[0]
          sum[1] += v[1]
          sum[2] += v[2]
          sum[3] += v[3]
          sum[4] += v[4] ?? v[1]
          sum[5] += v[5] ?? 0
          if (v[6] != null) sum[6] = (sum[6] ?? 0) + v[6]
          if (v[7] != null) sum[7] = (sum[7] ?? 0) + v[7]
        }
        if (recorded)
          series.push({ day: s.day, data: {}, labor: { world: sum } })
      }
    return { ...save, series }
  }, [save, years, detail])
  return (
    <LaborStats
      part={detail ? 'detail' : 'statistics'}
      id="world"
      save={aggregate}
      bases={Object.values(save.world.bases).filter(
        (b) => b.status !== 'abandoned',
      )}
    />
  )
}

export function WorldStats({ page, ...props }: Props) {
  return (
    <div className="worldStats">
      {page === '雇用・賃金' || page === '雇用・賃金推移' ? (
        <WorldLabor page={page} {...props} />
      ) : page === '貿易推移' ? (
        <TradeHistory {...props} />
      ) : page === '国家・天体ランキング' ? (
        <Rankings {...props} />
      ) : page === '生産・貿易' ? (
        <Production {...props} />
      ) : page === '技術・軍事' || page === '紛争・独立' ? (
        <Relations {...props} detail={page === '紛争・独立'} />
      ) : (
        <Overview {...props} charts={page === '人口・GDP推移'} />
      )}
    </div>
  )
}
