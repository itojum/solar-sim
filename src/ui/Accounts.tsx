import { Producers } from './Producers'
import { useMarkers } from './graphMarkers'
import { creditAmount as fmt, percentPoints, headcount } from './credits'
import { supplyStatus } from './supplyStatus'
import './supplyStatus.css'
import { annualNote, recentNote, priceNote } from './indicators'
import { tradeAverage } from './tradeAverage'
import { BusinessState } from './Businesses'
import { START_DAY, resources } from '../sim/core'
import { Combo } from './Combo'
import {
  Activity,
  type ReactNode,
  useLayoutEffect,
  useMemo,
  useEffect,
  useRef,
  useState,
} from 'react'
import uPlot from 'uplot'
import 'uplot/dist/uPlot.min.css'
import {
  ChevronLeft,
  ChevronRight,
  ArrowDownUp,
  ChevronDown,
  ChevronUp,
  Search,
} from 'lucide-react'
import { costBreakdown } from '../sim/costing'
import type { World, Base } from '../sim/types'
import type { Accounts as Ledger } from '../sim/accounts'
import { factoryDelay } from '../sim/industrialPolicy'
import { installation, facilityFor } from './factoryView'
import { products, productionRestriction } from '../sim/products'
import {
  type Scope,
  type Entry,
  scopes,
  total,
  entities,
  development,
  costRows,
  productSummary,
  partners,
  regionalAgreements,
  solarGDP,
} from './accountData'
import type { Save } from '../worker/types'
import { date } from './common'
import './accounts.css'

type Props = {
  current?: World
  averaged?: boolean
  years?: number
  save: Save
  scope: Scope
  id: string
  choose: (id: string) => void
  goNation: (id: string) => void
  trade?: boolean
  inventory?: boolean
  externalTradeSummary?: boolean
  part?: 'statistics' | 'detail'
  openBase: (id: string) => void
}
const full = new Intl.NumberFormat('ja-JP', { maximumSignificantDigits: 12 })
const precise = (n?: number) =>
  n == null || !Number.isFinite(n)
    ? '―'
    : Math.abs(n) > 0 && Math.abs(n) < 1e-7
      ? n.toExponential(5)
      : full.format(n)
const cash =
  (rate = 1) =>
  (n?: number) =>
    fmt(n == null ? undefined : n * rate)
const percent = (n?: number) => percentPoints(n == null ? n : n * 100)
const residents = (row: Entry) =>
  row.ledger?.residents ??
  row.bases.reduce(
    (n, b) => n + (b.status === 'abandoned' || b.unmanned ? 0 : b.population),
    0,
  )
function perPerson(row: Entry) {
  const n = residents(row)
  return row.ledger && n > 0 ? row.ledger.gdp / n : undefined
}
const tradeRatio = (a?: Ledger) =>
  a && a.gdp > 0 ? (a.exports + a.imports) / a.gdp : undefined
type TrendPoint = { day: number; value: (number | null)[] }
const gdpLines = ['名目GDP', '実質GDP']
const tradeLines = ['輸出額', '輸入額', '貿易収支']
const priceLines = ['消費者物価指数（CPI）', 'GDPデフレーター']
const changeLines = ['名目成長率', '実質成長率', 'インフレ率']
const palette = ['#65dbff', '#ffc574', '#7be7ae']
function Trend({
  points,
  trade = false,
  kind,
}: {
  points: TrendPoint[]
  trade?: boolean
  kind?: 'prices' | 'change'
}) {
  const labels = trade
    ? tradeLines
    : kind === 'prices'
      ? priceLines
      : kind === 'change'
        ? changeLines
        : gdpLines
  const title =
    kind === 'prices'
      ? '物価指数の推移（2026年＝100）'
      : kind === 'change'
        ? '成長率とインフレ率（前年比・%）'
        : trade
          ? '輸出入・貿易収支の推移（年換算 Cr）'
          : '名目・実質GDPの推移（年換算 Cr）'
  const ready = useMemo(
    () => points.filter((p) => p.value.some((n) => n != null)).length > 1,
    [points],
  )

  const ref = useRef<HTMLDivElement>(null)
  const [hover, setHover] = useState<number>()
  const point = points[hover ?? -1] ?? points.at(-1)
  const historyPlugins = useMarkers()
  useEffect(() => {
    const node = ref.current
    if (!node) return
    setHover(undefined)
    const size = () => ({ width: node.clientWidth, height: node.clientHeight })
    const axis = {
      stroke: '#a8b9ca',
      font: '12px sans-serif',
      ticks: { show: false },
      grid: { stroke: '#243549', width: 1 },
    }
    const plot = new uPlot(
      {
        plugins: historyPlugins,
        ...size(),
        scales: { x: { time: false } },
        legend: { show: false },
        cursor: { drag: { x: false, y: false }, points: { size: 6 } },
        axes: [
          { ...axis, space: 105, values: (_, xs) => xs.map((d) => date(d)) },
          {
            ...axis,
            size: 84,
            space: 40,
            values: (_, ys) => ys.map((v) => fmt(v)),
          },
        ],
        series: [
          {},
          ...labels.map((label, i) => ({
            label,
            stroke: palette[i],
            width: 2,
            points: { show: points.length < 4, size: 5 },
          })),
        ],
        hooks: { setCursor: [(p) => setHover(p.cursor.idx ?? undefined)] },
      },
      [
        points.map((p) => p.day),
        ...labels.map((_, i) => points.map((p) => p.value[i])),
      ],
      node,
    )
    const observer = new ResizeObserver(() => plot.setSize(size()))
    observer.observe(node)
    return () => {
      observer.disconnect()
      plot.destroy()
    }
  }, [historyPlugins, points, labels])
  return (
    <section className="acctTrend">
      <div>
        <b>{title}</b>
        {point && (
          <>
            <time>{date(point.day)}</time>
            {labels.map((label, i) => (
              <span key={label} style={{ color: palette[i] }}>
                ━ {label} {fmt(point.value[i] ?? undefined)}
                {kind === 'change' && point.value[i] != null ? '%' : ''}
              </span>
            ))}
          </>
        )}
      </div>
      {ready ? (
        <div className="an-chart" ref={ref} aria-label={title} />
      ) : (
        <p className="an-note">
          {kind === 'prices'
            ? '物価の記録が2回分そろうと推移を表示します。'
            : kind === 'change'
              ? '前年と比較できる決算が2回分そろうと推移を表示します。'
              : trade
                ? '貿易の記録が2回分そろうと推移を表示します。'
                : point
                  ? '次の集計以降、名目・実質GDPの推移を表示します。'
                  : '30日間の生産と取引を集計した後にGDPを表示します。'}
        </p>
      )}
    </section>
  )
}

function TradeTrend({ save, row }: { save: Save; row: Entry }) {
  const points = useMemo(() => {
    const values: TrendPoint[] = []
    const rate = save.world.usdPerCr ?? 1
    const day = save.world.accountsDay
    const current = day != null && day > START_DAY ? row.ledger : undefined
    const append = (day: number, exports: number, imports: number) => {
      if (
        day > (values.at(-1)?.day ?? -Infinity) &&
        Number.isFinite(exports) &&
        Number.isFinite(imports)
      )
        values.push({
          day,
          value: [exports * rate, imports * rate, (exports - imports) * rate],
        })
    }
    for (const sample of save.series) {
      const pair = sample.trade?.[row.id]
      if (
        !pair ||
        sample.day === START_DAY ||
        (current && day != null && sample.day >= day)
      )
        continue
      append(sample.day, pair[0], pair[1])
    }
    if (current && day != null) append(day, current.exports, current.imports)
    return values
  }, [save, row])
  const [smooth, setSmooth] = useState(false)
  const averaged = useMemo(() => tradeAverage(points), [points])
  const enabled = averaged.length >= 2
  return (
    <div className="an nationalAccounts">
      <div className="an-switch" aria-label="貿易の集計期間">
        <button
          aria-pressed={!smooth || !enabled}
          onClick={() => setSmooth(false)}
        >
          各決算
        </button>
        <button
          aria-pressed={smooth && enabled}
          disabled={!enabled}
          onClick={() => setSmooth(true)}
        >
          12期移動平均
        </button>
      </div>
      <Trend trade points={smooth && enabled ? averaged : points} />
      <p className="an-note">
        貿易収支 ＝ 輸出額 −
        輸入額。納品した30日間の取引を年換算するため、大口の到着前後で振れます。12期移動平均では連続した360日分を使い、年次に間引いた期間は除きます。13回目の決算から切り替えられます。
      </p>
    </div>
  )
}

function sortMark(selected: boolean, desc: boolean) {
  const Icon = selected ? (desc ? ChevronDown : ChevronUp) : ArrowDownUp
  return <Icon size={14} />
}
const ranks = [
  ['名目GDP', (row: Entry) => total(row.ledger, 'gdp')],
  ['実質GDP', (row: Entry) => total(row.ledger, 'real')],
  ['1人当たり', (row: Entry) => perPerson(row) ?? -Infinity],
  ['輸出', (row: Entry) => total(row.ledger, 'exports')],
  ['輸入', (row: Entry) => total(row.ledger, 'imports')],
] as const
function Ranking({
  rate,
  rows,
  active,
  scope,
  choose,
}: {
  rate: number
  rows: Entry[]
  active: Entry
  scope: Scope
  choose: (id: string) => void
}) {
  const [sort, set] = useState(0),
    [desc, direction] = useState(true)
  const list = [...rows].sort(
    (a, b) =>
      (desc ? -1 : 1) *
      (sort < 0
        ? a.name.localeCompare(b.name, 'ja')
        : ranks[sort][1](a) - ranks[sort][1](b)),
  )
  return (
    <div className="an-scroll acctRanking">
      <table>
        <thead>
          <tr>
            {[scopes[scope], ...ranks.map(([s]) => s)].map((label, i) => (
              <th
                key={label}
                aria-sort={
                  sort === i - 1 ? (desc ? 'descending' : 'ascending') : 'none'
                }
              >
                <button
                  onClick={() => {
                    set(i - 1)
                    direction(sort === i - 1 ? !desc : i > 0)
                  }}
                >
                  {label}
                  {sortMark(sort === i - 1, desc)}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {list.map((row) => (
            <tr
              className={row.id === active.id ? 'an-current' : ''}
              onClick={() => choose(row.id)}
              key={row.id}
            >
              <td>
                <button aria-pressed={row.id === active.id}>{row.name}</button>
              </td>
              {ranks.map(([name, get]) => (
                <td key={name} title={precise(get(row) * rate)}>
                  {fmt(get(row) * rate)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

type Summary = ReturnType<typeof productSummary>
function Products({
  world,
  bases,
  rate,
  pick,
  items,
  ready,
}: {
  world: World
  bases: Base[]
  pick: SelectItem
  rate: number
  items: Summary['items']
  ready: boolean
}) {
  const money = cash(rate)
  const signals = useMemo(
    () =>
      items.map((item) => {
        if (!ready) return
        const days = item.used > 0 ? (30 * item.stock) / item.used : undefined
        if (!item.forecast || item.made > 0 || item.imports > 0)
          return days != null && days >= 3650
            ? { short: false, text: '実績消費が少量' }
            : undefined
        let site: Base | undefined
        for (const b of bases)
          if (
            b.plant &&
            b.status !== 'abandoned' &&
            (!site ||
              (b.plant.forecast?.[item.id] ?? 0) >
                (site.plant?.forecast?.[item.id] ?? 0))
          )
            site = world.bases[b.id]
        const state = site && supplyStatus(world, site, item.id)
        if (!site || !state) return
        return {
          short: state.short,
          text:
            (bases.length > 1 ? site.name + ' ・ ' : '') +
            state.production +
            '。' +
            state.sourcing,
        }
      }),
    [world, bases, items, ready],
  )
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState('')
  const filtered = items.filter(
    (p) => (!group || p.group === group) && p.name.includes(query.trim()),
  )
  return (
    <>
      <div className="an-tools">
        <label>
          <Search size={15} />
          <input
            type="search"
            aria-label="品目検索"
            placeholder="品目を検索"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <Combo
          aria-label="産業"
          value={group}
          onChange={(e) => setGroup(e.target.value)}
        >
          <option value="">全産業</option>
          {Array.from(new Set(items.map((p) => p.group)), (g) => (
            <option key={g}>{g}</option>
          ))}
        </Combo>
        <span>
          {filtered.length} / {items.length} 品目
        </span>
      </div>
      <p className="an-note">
        在庫は現在の保有量です。生産・消費は1期（30日）あたりの数量、予測需要と生産計画は最新の30日分です。残り日数は在庫量を実績消費量で割って30日を掛けた値です。消費が少なければ長期になり、ゼロなら「―」です。予測需要は注文の成立や実際の購入を保証しません。
        生産・輸入がともにゼロの品目には、予測需要が最大の拠点の現状を表示します。輸入額には国内調達・輸送中の貨物を含みません。品目を選ぶと生産国の割合や補充条件、不足の影響を確認できます。
      </p>
      <div className="an-scroll acctItems acctGoods">
        <table aria-label="資源・加工品の在庫と需給">
          <thead>
            <tr>
              <th>品目</th>
              <th>在庫量</th>
              <th>残り日数</th>
              <th>生産量</th>
              <th>
                消費量<small>うち中間投入</small>
              </th>
              <th className="acctOutlook">
                予測需要<small>うち契約受注</small>
              </th>
              <th className="acctOutlook">生産計画</th>
              <th>
                域内単価<small>うち輸送費</small>
              </th>
              <th>
                輸出額<small>年換算</small>
              </th>
              <th>
                輸入額<small>年換算</small>
              </th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((p) => {
              const days =
                ready && p.used > 0 ? (30 * p.stock) / p.used : undefined
              const stock = p.count ? p.stock : undefined
              return (
                <tr key={p.id} onClick={() => pick(p.id)}>
                  <td>
                    <button>
                      {p.name}
                      <ChevronRight size={14} />
                    </button>
                    <small>{p.group}</small>
                    {signals[p.id] && (
                      <small
                        className="supplyFlag"
                        data-short={signals[p.id]!.short}
                      >
                        {signals[p.id]!.text}
                      </small>
                    )}
                  </td>
                  <td title={precise(stock)}>{fmt(stock)}</td>
                  <td
                    className={
                      days != null && days < 30 ? 'acctLow' : undefined
                    }
                    title={precise(days)}
                  >
                    {days == null ? '―' : fmt(days) + '日'}
                  </td>
                  <td title={ready ? precise(p.made) : undefined}>
                    {fmt(ready ? p.made : undefined)}
                  </td>
                  <td title={ready ? precise(p.used) : undefined}>
                    {fmt(ready ? p.used : undefined)}
                    <small>{fmt(ready ? p.inputs : undefined)}</small>
                  </td>
                  <td className="acctOutlook" title={precise(p.forecast)}>
                    {fmt(p.forecast)}
                    <small>{fmt(p.orders)}</small>
                  </td>
                  <td className="acctOutlook" title={precise(p.plan)}>
                    {fmt(p.plan)}
                  </td>
                  <td
                    className="acctPrice"
                    title={
                      p.domestic == null
                        ? undefined
                        : precise(p.domestic * rate) + ' Cr'
                    }
                  >
                    {money(p.domestic)}
                    <small>{money(p.freight)}</small>
                  </td>
                  <td title={ready ? precise(p.exports * rate) : undefined}>
                    {money(ready ? p.exports : undefined)}
                  </td>
                  <td title={ready ? precise(p.imports * rate) : undefined}>
                    {money(ready ? p.imports : undefined)}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {!filtered.length && (
          <p className="an-note">この条件に合う品目はありません。</p>
        )}
      </div>
      <p className="an-note">
        予測需要は人口や設備から見込んだ需要を70％、消費の推移を30％として、契約出荷や必要な部材を加えた量です。生産計画は在庫や設備の状況を反映します。域内単価とそのうちの輸送費は目標在庫量で重み付けした平均額（Cr）です。品目名から拠点別の在庫・原価・採算を確認できます。
      </p>
    </>
  )
}

type CostProps = {
  current?: World
  world: World
  bases: Base[]
  openBase: (id: string) => void
}
const tone = (amount?: number) =>
  amount == null ? 'var(--an-muted)' : amount < 0 ? '#ff958b' : '#79e3b9'
const signedCost = (amount?: number, rate = 1) =>
  (amount != null && amount * rate >= 0.0001 ? '+' : '') + cash(rate)(amount)

function UnitCost({
  current,
  world,
  bases,
  openBase,
  item,
}: CostProps & { item: number }) {
  const money = cash(world.usdPerCr)
  const [id, choose] = useState('')
  const b =
    bases.find((b) => b.id === id) ??
    bases.find((b) => b.plant?.halted?.[item]) ??
    bases[0]
  const f = world.factions[b.ownerId]
  const p = b.plant!
  const quote = p.unitCost ? costBreakdown(b, f, item) : undefined
  const name = products[item].name
  const factory = facilityFor(b, item)
  const business = factory ? b.businesses?.[factory] : undefined
  const delay =
    factory && b.factoryProject?.name === factory
      ? factoryDelay(b, f)
      : undefined
  const price = p.price[item],
    manufacturing = p.productionCost?.[item]
  const direct = p.freight?.[item]
  const stock =
    item < resources.length ? b.stock[resources[item]] : p.stock[item]
  const embedded = stock > 0 ? p.embeddedFreight?.[item] : undefined
  const paid =
    stock > 0 && embedded != null ? (p.stockFreight?.[item] ?? 0) : undefined
  const margin = manufacturing == null ? undefined : price - manufacturing
  const restriction = productionRestriction(b, f, item)
  const signal = supplyStatus(current ?? world, current?.bases[b.id] ?? b, item)
  const status =
    restriction || p.halted?.[item]
      ? '生産停止'
      : p.made[item] > 0
        ? '生産実績あり'
        : '生産実績なし'
  return (
    <div className="acctQuote">
      <div className="an-tools">
        <strong>{name}の原価</strong>
        <Combo
          value={b.id}
          onChange={(e) => choose(e.target.value)}
          aria-label="原価の内訳を表示する拠点"
        >
          {bases.map((base) => (
            <option value={base.id} key={base.id}>
              {base.name}
              {base.plant?.halted?.[item] ? '（停止）' : ''}
            </option>
          ))}
        </Combo>
        <span
          style={{
            color: restriction || p.halted?.[item] ? '#ff958b' : 'inherit',
          }}
        >
          {status}
        </span>
        <button className="an-action" onClick={() => openBase(b.id)}>
          拠点を見る
        </button>
      </div>
      <div className="acctLedger">
        <span>
          必要施設 <b>{factory ?? '対象外'}</b>
        </span>
        {factory && (
          <span>
            設置状況 <b>{installation(b, factory, f)}</b>
          </span>
        )}
        {factory && b.factoryProject?.name === factory && (
          <span>
            建設進捗{' '}
            <b>
              {fmt(b.factoryProject.progress)} / {fmt(b.factoryProject.months)}{' '}
              期
            </b>
          </span>
        )}
        <span>
          在庫量 <b>{fmt(stock)}</b>
        </span>
        <span>
          残り日数{' '}
          <b>
            {world.accountsDay !== START_DAY && p.used[item] > 0
              ? fmt((30 * stock) / p.used[item]) + '日'
              : '―'}
          </b>
        </span>
        <span>
          生産量 / 期{' '}
          <b>{world.accountsDay === START_DAY ? '―' : fmt(p.made[item])}</b>
        </span>
        <span>
          産業政策 <b>{b.recovery ? '復旧優先' : '通常'}</b>
        </span>
      </div>
      <div className="acctLedger">
        <span>
          予測需要（30日） <b>{fmt(p.forecast?.[item])}</b>
        </span>
        <span>
          うち契約受注{' '}
          <b>
            {fmt(
              p.forecast?.[item] == null
                ? undefined
                : (b.supplyOrders?.[item] ?? 0),
            )}
          </b>
        </span>
        <span>
          生産計画（30日） <b>{fmt(p.plan?.[item])}</b>
        </span>
        <span>
          目標在庫 <b>{fmt(p.target[item])}</b>
        </span>
      </div>
      {signal && world.accountsDay !== START_DAY && (
        <div className="supplyNote" data-short={signal.short}>
          <b>現在の供給条件　{signal.label}</b>
          <div>
            生産 ・ {signal.production}　／　
            {item < 5 ? '同一天体の取引' : '調達'} ・ {signal.sourcing}
          </div>
          <div>
            最新30日の消費で{' '}
            {signal.days == null ? '算出不可' : fmt(signal.days) + '日分'}
            　／　予測需要で{' '}
            {signal.horizon == null ? '算出不可' : fmt(signal.horizon) + '日分'}
            。
            {signal.slow
              ? '実績消費が在庫に対して少ないため、日数が長くなっています。'
              : ''}
            輸送・劣化・今後の増産は見込んでいません。
          </div>
          <div>不足時の影響 ・ {signal.impact}</div>
        </div>
      )}
      {business && (
        <div className="acctLedger">
          <span>
            施設 <BusinessState entry={business} /> {business.reason}
          </span>
          <span>
            稼働率 <b>{percent(business.rate)}</b>
          </span>
          <span>
            月間営業損益{' '}
            <b style={{ color: tone(business.profit) }}>
              {signedCost(business.profit, world.usdPerCr)} Cr
            </b>
          </span>
          <span>
            法人税{' '}
            <b>{business.tax == null ? '―' : money(business.tax) + ' Cr'}</b>
          </span>
          <span>
            内部留保 <b>{money(business.reserves)} Cr</b>
          </span>
          {business.closedDay != null && (
            <span>
              閉鎖日 <b>{date(business.closedDay)}</b>
            </span>
          )}
        </div>
      )}
      {delay && (
        <p className="an-note factoryRecover">建設の中断理由 ・ {delay}</p>
      )}
      {restriction && (
        <p className="an-note">
          現地生産不可 ・ {restriction}
          。製造原価は生産できると仮定した試算です。
        </p>
      )}
      <div className="acctLedger">
        <span>
          域内単価 <b>{money(price)}</b>
        </span>
        <span>
          現地単価（直接輸送費を除く） <b>{money(price - (direct ?? 0))}</b>
        </span>
        <span>
          直接輸送費 <b>{money(direct)}</b>
        </span>
        <span>
          前回の製造原価 <b>{money(manufacturing)}</b>
        </span>
        <span>
          単位利益{' '}
          <b style={{ color: tone(margin) }}>
            {signedCost(margin, world.usdPerCr)}
          </b>
        </span>
      </div>
      <div className="acctLedger acctUnitStock">
        <span>
          在庫原価 <b>{money(stock > 0 ? p.unitCost?.[item] : undefined)}</b>
        </span>
        <span>
          累積輸送費 <b>{money(embedded)}</b>
        </span>
        <span>
          直接分 <b>{money(paid)}</b>
        </span>
        <span>
          間接分{' '}
          <b>
            {money(
              embedded != null && paid != null
                ? Math.max(0, embedded - paid)
                : undefined,
            )}
          </b>
        </span>
      </div>
      {quote ? (
        <>
          <div className="acctParts">
            {(
              [
                ['原材料', quote.materials],
                ['エネルギー', quote.energy],
                ['労務', quote.labor],
                ['保守', quote.maintenance],
                ['減価償却', quote.depreciation],
                ['加工損失', quote.loss],
                ['加工', quote.processing],
                ['製造原価の試算', quote.total],
              ] as const
            ).map(([title, v]) => (
              <span key={title}>
                {title}
                <b>{money(v)}</b>
              </span>
            ))}
          </div>
          {item >= resources.length && (
            <small>
              加工品の単価は基準単価・製造原価・直近の直接輸送費を除いた在庫原価をもとに、在庫の過不足と競争に応じて変化します。
            </small>
          )}
          <small>
            現時点の費用で1単位を製造した場合の試算です。原材料・エネルギーに含まれる輸送費は{' '}
            {money(quote.freight)} Cr
            です。前回の製造原価とは異なる場合があります。
          </small>
        </>
      ) : (
        <small>製造原価の記録はまだありません。</small>
      )}
    </div>
  )
}

type SelectItem = (id: number) => void
export function CostPage({
  pick,
  current,
  world,
  bases,
  openBase,
  item,
  back,
  children,
}: CostProps & {
  pick?: SelectItem
  item: number
  back: () => void
  children?: ReactNode
}) {
  const active = bases.filter((b) => b.plant && b.status !== 'abandoned')
  const p = products[item]
  const button = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    button.current?.focus({ preventScroll: true })
  }, [])
  return (
    <div className="nationalAccounts acctCosts acctCostDetail">
      <div className="an-tools">
        <button ref={button} className="an-action" onClick={back}>
          <ChevronLeft size={16} /> 品目一覧に戻る
        </button>
        <strong>
          {p.name} ・ {p.group}
        </strong>
        <span>基準単価 {cash(world.usdPerCr)(p.price)} Cr / 単位</span>
      </div>
      <Producers world={world} bases={bases} item={item} pick={pick} />
      {active.length ? (
        <UnitCost
          current={current}
          world={world}
          bases={active}
          openBase={openBase}
          item={item}
        />
      ) : (
        <p className="an-note">この地域には稼働中の拠点がありません。</p>
      )}
      {children}
    </div>
  )
}

// Keep list filters and horizontal scroll intact while the selected product
// has its own page. React suspends observers for hidden charts.
export function ProductView({
  children,
  chart,
  ...props
}: CostProps & {
  children: (pick: SelectItem) => ReactNode
  chart?: (id: number) => ReactNode
}) {
  const [item, select] = useState<number>()
  const host = useRef<HTMLDivElement>(null)
  const from = useRef<
    { scroll: number; button: HTMLElement | null } | undefined
  >(undefined)
  function rememberList() {
    if (item != null) return
    const panel = host.current?.closest('.analysisContent')
    from.current = {
      scroll: panel?.scrollTop ?? 0,
      button:
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null,
    }
  }
  useLayoutEffect(() => {
    const scroller = host.current?.closest('.analysisContent')
    if (item != null) {
      if (scroller) scroller.scrollTop = 0
    } else if (from.current) {
      if (scroller) scroller.scrollTop = from.current.scroll
      from.current.button?.focus({ preventScroll: true })
      from.current = undefined
    }
  }, [item])
  return (
    <div ref={host} onClickCapture={rememberList}>
      {item != null && (
        <CostPage
          {...props}
          pick={select}
          item={item}
          back={() => select(undefined)}
        >
          {chart?.(item)}
        </CostPage>
      )}
      <Activity mode={item == null ? 'visible' : 'hidden'}>
        {children(select)}
      </Activity>
    </div>
  )
}

export function ProductCosts({
  rate = 1,
  bases,
  pick,
}: {
  rate?: number
  bases: Base[]
  pick: SelectItem
}) {
  const money = cash(rate)
  const [query, search] = useState('')
  const [mode, filter] = useState('all')
  const active = useMemo(
    () => bases.filter((b) => b.plant && b.status !== 'abandoned'),
    [bases],
  )
  const rows = useMemo(() => costRows(active), [active])
  const labels = useMemo(() => {
    const sample = [
      active.find((b) => !b.unmanned),
      active.find((b) => b.unmanned),
    ]
    return products.map((_, i) =>
      [
        ...new Set(sample.map((b) => b && facilityFor(b, i)).filter(Boolean)),
      ].join('・'),
    )
  }, [active])
  const visible = rows.filter(
    (p) =>
      (mode === 'all' ||
        (mode === 'loss' ? (p.margin ?? 0) < 0 : p.halted > 0)) &&
      (p.name.includes(query.trim()) ||
        p.group.includes(query.trim()) ||
        labels[p.id].includes(query.trim())),
  )
  return (
    <div className="nationalAccounts acctCosts">
      <div className="an-tools">
        <strong>原価・採算</strong>
        <label>
          <Search size={15} />
          <input
            type="search"
            aria-label="原価表の品目検索"
            placeholder="品目・産業・施設を検索"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </label>
        <div className="an-switch">
          {[
            ['all', 'すべて'],
            ['loss', '採算割れ'],
            ['halt', '停止拠点あり'],
          ].map(([id, label]) => (
            <button
              key={id}
              aria-pressed={mode === id}
              onClick={() => filter(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <span>
          {visible.length} / {rows.length} 品目　Cr / 単位
        </span>
      </div>
      <p className="an-note">
        品目を選ぶと生産国の割合と拠点別の費用を確認できます。累積輸送費は在庫原価のうち、最後の輸送で支払った直接分と、原材料などに含まれる間接分の合計です。
      </p>
      <div className="an-scroll acctItems">
        <table>
          <thead>
            <tr>
              {[
                '品目・必要施設',
                '在庫原価',
                '累積輸送費',
                'うち直接分',
                'うち間接分',
                '販売単価',
                '製造原価',
                '単位利益',
                '停止 / 報告拠点',
              ].map((t) => (
                <th key={t}>{t}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visible.map((p) => (
              <tr key={p.id} onClick={() => pick(p.id)}>
                <td>
                  <button>
                    {p.name}
                    <ChevronRight size={14} />
                  </button>
                  <small>{labels[p.id] || '対象外'}</small>
                </td>
                <td
                  title={
                    p.unitCost != null ? precise(p.unitCost * rate) : undefined
                  }
                >
                  {money(p.unitCost)}
                </td>
                <td
                  title={
                    p.embeddedFreight != null
                      ? precise(p.embeddedFreight * rate)
                      : undefined
                  }
                >
                  {money(p.embeddedFreight)}
                </td>
                <td
                  title={
                    p.directFreight != null
                      ? precise(p.directFreight * rate)
                      : undefined
                  }
                >
                  {money(p.directFreight)}
                </td>
                <td
                  title={
                    p.indirectFreight != null
                      ? precise(p.indirectFreight * rate)
                      : undefined
                  }
                >
                  {money(p.indirectFreight)}
                </td>
                <td
                  className="acctPrice"
                  title={p.price != null ? precise(p.price * rate) : undefined}
                >
                  {money(p.price)}
                </td>
                <td
                  title={
                    p.productionCost != null
                      ? precise(p.productionCost * rate)
                      : undefined
                  }
                >
                  {money(p.productionCost)}
                </td>
                <td
                  title={
                    p.margin != null ? precise(p.margin * rate) : undefined
                  }
                  style={{ color: tone(p.margin) }}
                >
                  {signedCost(p.margin, rate)}
                </td>
                <td style={{ color: p.halted ? '#ffb578' : undefined }}>
                  {p.reporting ? p.halted + ' / ' + p.reporting : '―'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!visible.length && (
          <p className="an-note">条件に合う品目はありません。</p>
        )}
      </div>
      <p className="an-note">
        在庫原価には仕入代金・関税や製造費が含まれます。在庫原価は在庫量で、販売単価と製造原価は1期あたりの生産量で重み付けしています。生産量がゼロの品目は拠点の単純平均です。単位利益は販売単価から製造原価を引いた目安です。採算割れや材料不足で生産を停止することがあります。在庫や記録がない欄は「―」です。
      </p>
    </div>
  )
}

export function Industry({
  industry,
  items,
  rate = 1,
}: Summary & { rate?: number }) {
  const money = cash(rate)
  const shared = items.filter((p) => p.sharedUnits > 0)
  const max = Math.max(...industry.map((g) => Math.abs(g.added)), 1e-12)
  return (
    <>
      <p className="an-note">
        <strong>名目付加価値 ＝ 生産額 − 中間投入額</strong>
        。原材料や電力などの費用を、製品ごとの必要量と実際の生産量に応じて各産業に配分します。金額は年換算のCrです。
      </p>
      <div className="an-scroll">
        <table>
          <thead>
            <tr>
              <th>産業</th>
              <th>生産額</th>
              <th>中間投入額</th>
              <th>名目付加価値</th>
              <th>規模比較</th>
            </tr>
          </thead>
          <tbody>
            {industry.map((g) => (
              <tr key={g.name}>
                <td>
                  {g.name}
                  {g.name === '共通投入' && (
                    <small>産業を特定できない費用</small>
                  )}
                </td>
                <td title={precise(g.gross * rate)}>{money(g.gross)}</td>
                <td title={precise(g.cost * rate)}>{money(g.cost)}</td>
                <td title={precise(g.added * rate)}>{money(g.added)}</td>
                <td>
                  <span className="an-track">
                    <span
                      style={{
                        width: (100 * Math.abs(g.added)) / max + '%',
                        background: g.added >= 0 ? '#66d7f7' : '#fc927b',
                      }}
                    />
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {shared.length > 0 && (
        <details open className="an-note">
          <summary>共通投入の内訳（{shared.length}品目）</summary>
          <p>
            各拠点で実際に使った資材のうち、今期の生産記録から使用先の産業を特定できなかった分です。生産額を持たないため、表では費用がそのままマイナスになります。GDPからは一度だけ差し引きます。
          </p>
          <div className="an-scroll">
            <table>
              <thead>
                <tr>
                  <th>品目</th>
                  <th>使用量（30日分）</th>
                  <th>年換算額（Cr）</th>
                </tr>
              </thead>
              <tbody>
                {shared.map((p) => (
                  <tr key={p.id}>
                    <td>{p.name}</td>
                    <td>{fmt(p.sharedUnits)}</td>
                    <td>{money(p.sharedCost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </>
  )
}

type TradeScope = { world: World; scope: Scope; id: string }
export function TradeSummary({ world: w, scope, id }: TradeScope) {
  const a =
    scope === 'nation'
      ? w.factions[id]?.accounts
      : scope === 'body'
        ? w.bodyAccounts?.[id]
        : w.bases[id]?.accounts
  const money = cash(w.usdPerCr)
  return (
    <section className="an nationalAccounts" aria-label="貿易額の概要">
      <div className="acctKPIs acctTradeKPIs">
        {[
          ['貿易総額', a ? a.exports + a.imports : undefined],
          ['輸出額', a?.exports],
          ['輸入額', a?.imports],
          ['貿易収支', a ? a.exports - a.imports : undefined],
          ['輸入関税', a?.customs],
        ].map(([label, value]) => (
          <div
            key={label}
            title={
              typeof value === 'number'
                ? precise(value * (w.usdPerCr ?? 1)) + ' Cr'
                : undefined
            }
          >
            {label}（年換算 Cr）<b>{money(value as number | undefined)}</b>
          </div>
        ))}
      </div>
      <p className="an-note">
        <strong>貿易収支 ＝ 輸出額 − 輸入額</strong>
        。貿易総額は輸出額と輸入額の合計です。輸出代金は売り手が受け取り、輸入関税は政府の歳入になります。財政収支は政府の歳入から歳出を引いた額です。
      </p>
    </section>
  )
}

const perPage = 15
function Agreements({ world: w, scope, id }: TradeScope) {
  const rows = useMemo(() => regionalAgreements(w, scope, id), [w, scope, id])
  const [status, filter] = useState('')
  const [query, search] = useState('')
  const [offset, move] = useState(0)
  const nation = (key: string) => w.factions[key]?.name ?? key
  const base = (key: string) => w.bases[key]?.name ?? key
  const money = cash(w.usdPerCr)
  const text = query.trim()
  const visible = rows.filter(
    ([, a]) =>
      (!status || status === a.state) &&
      (!text ||
        [
          products[a.item]?.name,
          nation(a.seller),
          nation(a.buyer),
          base(a.from),
          base(a.to),
          a.reason,
        ].some((v) => v?.includes(text))),
  )
  const max = Math.max(0, Math.ceil(visible.length / perPage) - 1)
  const page = Math.min(offset, max)
  return (
    <section className="acctAgreements">
      <div className="an-tools">
        <strong>供給契約</strong>
        {rows.length > 0 && (
          <>
            <label>
              <Search size={14} />
              <input
                type="search"
                aria-label="供給契約を検索"
                placeholder="品目・国・拠点を検索"
                value={query}
                onChange={(e) => {
                  search(e.target.value)
                  move(0)
                }}
              />
            </label>
            <Combo
              value={status}
              aria-label="契約の状態"
              onChange={(e) => {
                filter(e.target.value)
                move(0)
              }}
            >
              <option value="">すべての状態</option>
              {['有効', '保留', '終了'].map((key) => (
                <option key={key} value={key}>
                  {key}（{rows.filter(([, a]) => a.state === key).length}）
                </option>
              ))}
            </Combo>
            <span>
              {visible.length} / {rows.length} 件
            </span>
            {max > 0 && (
              <span>
                <button
                  className="an-action"
                  aria-label="契約の前のページ"
                  disabled={!page}
                  onClick={() => move(page - 1)}
                >
                  <ChevronLeft size={14} />
                </button>
                {page + 1} / {max + 1}
                <button
                  className="an-action"
                  aria-label="契約の次のページ"
                  disabled={page === max}
                  onClick={() => move(page + 1)}
                >
                  <ChevronRight size={14} />
                </button>
              </span>
            )}
          </>
        )}
      </div>
      {visible.length > 0 ? (
        <>
          <div className="an-scroll" key={[status, text, page].join('/')}>
            <table aria-label="供給契約一覧">
              <thead>
                <tr>
                  {[
                    '品目・状態',
                    '売り手 → 買い手',
                    '1回の数量',
                    '契約単価',
                    '納入 / 発注',
                    '輸送中',
                    '次回発注',
                    '満期・更新',
                    '状況',
                  ].map((t) => (
                    <th key={t}>{t}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible
                  .slice(page * perPage, (page + 1) * perPage)
                  .map(([key, a]) => (
                    <tr key={key}>
                      <td>
                        {products[a.item]?.name}
                        <small data-contract={a.state}>{a.state}</small>
                      </td>
                      <td>
                        {base(a.from)} → {base(a.to)}
                        <small>
                          {nation(a.seller)} → {nation(a.buyer)}
                        </small>
                      </td>
                      <td>
                        {fmt(a.quantity)}
                        <small>{a.interval} 日ごと</small>
                      </td>
                      <td>
                        {money(a.unitPrice)}
                        <small>Cr / 単位</small>
                      </td>
                      <td>
                        {fmt(a.delivered)} / {fmt(a.ordered)}
                        <small>
                          納入率{' '}
                          {a.ordered > 0
                            ? percent(a.delivered / a.ordered)
                            : '―'}
                        </small>
                      </td>
                      <td>{fmt(a.inTransit)}</td>
                      <td>
                        {a.state === '終了' ? '―' : date(a.next)}
                        <small>見送り {a.misses} 回</small>
                      </td>
                      <td title={'契約開始 ' + date(a.start)}>
                        {date(a.ended ?? a.expires)}
                        <small>
                          {a.state === '終了' ? '終了' : '満期'} ・ 更新{' '}
                          {a.renewals} 回
                        </small>
                      </td>
                      <td>{a.reason}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
          <p className="an-note">
            契約期間は360日です。満期に需要と納入実績を確認し、更新時に単価を見直します。発注数と納入数は累計です。輸送中の数量は納入数に含みません。国内の契約も表示します。
          </p>
        </>
      ) : (
        <p className="an-note">
          {rows.length
            ? '該当する供給契約はありません。'
            : '供給契約の記録はありません。'}
        </p>
      )}
    </section>
  )
}

function Transactions({
  goNation,
  w,
  scope,
  id,
}: {
  goNation: (id: string) => void
  w: World
  scope: Scope
  id: string
}) {
  const money = cash(w.usdPerCr)
  const { totals, recent } = partners(w, scope, id)
  const name = (key: string) => w.factions[key]?.name ?? key
  if (!recent.length)
    return <p className="an-note">直近の国際取引に該当する記録はありません。</p>
  return (
    <>
      <p className="an-note">
        全体で保持している直近の国際取引から抽出した{recent.length}
        件の実額（Cr）です。販売額・購入額には輸送費が含まれます。請求額は販売額に関税を加えた金額で、到着単価は請求額を数量で割った値です。
      </p>
      <div className="an-scroll acctPartners">
        <table>
          <thead>
            <tr>
              <th>取引相手国</th>
              <th>販売額</th>
              <th>購入額</th>
              <th>差額</th>
            </tr>
          </thead>
          <tbody>
            {totals.map(([key, t]) => (
              <tr key={key}>
                <td>
                  <button className="an-action" onClick={() => goNation(key)}>
                    {name(key)}
                  </button>
                </td>
                <td>{money(t.sales)}</td>
                <td>{money(t.orders)}</td>
                <td>{money(t.sales - t.orders)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="an-scroll acctItems">
        <table>
          <thead>
            <tr>
              {[
                '決済日',
                '売り手',
                '買い手',
                '品目',
                '数量',
                '到着単価（関税込）',
                'うち輸送費',
                '販売額',
                '関税',
                '請求額',
                '売り手の利益',
              ].map((h) => (
                <th key={h}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {recent.map((d, i) => {
              const bill = d.value + (d.tariff ?? 0)
              return (
                <tr key={i}>
                  <td>{date(d.day)}</td>
                  <td>
                    {name(d.seller)}
                    <small>{w.bases[d.from]?.name}</small>
                  </td>
                  <td>
                    {name(d.buyer)}
                    <small>{w.bases[d.to]?.name}</small>
                  </td>
                  <td>{products[d.item]?.name}</td>
                  <td>{fmt(d.quantity)}</td>
                  <td className="acctPrice">
                    {money(d.quantity > 0 ? bill / d.quantity : undefined)}
                  </td>
                  <td>
                    {money(
                      d.quantity > 0 && d.freight != null
                        ? d.freight / d.quantity
                        : undefined,
                    )}
                  </td>
                  <td>{money(d.value)}</td>
                  <td>{money(d.tariff)}</td>
                  <td>{money(bill)}</td>
                  <td>{money(d.profit)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </>
  )
}

export function Accounts({
  save,
  openBase,
  scope,
  id,
  choose,
  goNation,
  trade,
  part,
  externalTradeSummary,
  inventory,
  averaged = false,
  current,
  years = 0,
}: Props) {
  const w = save.world
  const rate = w.usdPerCr ?? 1
  const money = cash(rate)
  const [tab, setTab] = useState(0)
  const rows = useMemo(
    () =>
      entities(w, scope, id).filter(
        (r) => scope !== 'base' || r.bases[0]?.bodyId === w.bases[id]?.bodyId,
      ),
    [w, scope, id],
  )
  const active = rows.find((r) => r.id === id)
  const bank = scope === 'nation' ? w.factions[id]?.bank : undefined
  const series = useMemo(
    () =>
      active && !trade && !inventory
        ? development(
            save,
            scope,
            active,
            averaged,
            part === 'detail' ? 2 : years,
          )
        : undefined,
    [save, scope, active, trade, inventory, averaged, years, part],
  )
  const summary = useMemo(
    () =>
      active && inventory
        ? productSummary(active.bases, active.ledger)
        : undefined,
    [active, inventory],
  )
  const points = useMemo(
    () =>
      part === 'detail'
        ? []
        : (series?.points.map((p) => ({
            day: p.day,
            value: [
              p.nominal == null ? null : p.nominal * rate,
              p.real == null ? null : p.real * rate,
            ],
          })) ?? []),
    [series, part, rate],
  )
  const metrics = useMemo(() => {
    const rows = part === 'statistics' ? (series?.points ?? []) : []
    return {
      prices: rows.map((p) => ({
        day: p.day,
        value: [p.cpi, p.deflator ?? null],
      })),
      change: rows.map((p) => ({
        day: p.day,
        value: [p.nominalGrowth, p.growth, p.inflation].map((v) =>
          v == null ? null : v * 100,
        ),
      })),
    }
  }, [part, series])
  if (!active) return <p className="an-empty">集計対象がありません。</p>
  const a = active.ledger
  if (inventory && summary) {
    if (!active.bases.some((b) => b.status !== 'abandoned'))
      return <p className="an-note">稼働中の拠点がありません。</p>
    return (
      <ProductView
        current={current}
        world={w}
        bases={active.bases}
        openBase={openBase}
      >
        {(pick) => (
          <div className="an nationalAccounts">
            <div className="an-tools">
              <strong>{active.name}の資源・加工品</strong>
              <div className="an-switch">
                {['品目別需給', '原価・採算'].map((name, i) => (
                  <button
                    key={name}
                    aria-pressed={tab === i}
                    onClick={() => setTab(i)}
                  >
                    {name}
                  </button>
                ))}
              </div>
            </div>
            {tab === 0 ? (
              <Products
                world={current ?? w}
                bases={active.bases}
                rate={rate}
                pick={pick}
                items={summary.items}
                ready={!!a && w.accountsDay !== START_DAY}
              />
            ) : (
              <ProductCosts rate={rate} bases={active.bases} pick={pick} />
            )}
          </div>
        )}
      </ProductView>
    )
  }
  if (part === 'statistics')
    return trade ? (
      <TradeTrend save={save} row={active} />
    ) : (
      <div className="an nationalAccounts">
        <Trend points={points} />
        <div className="acctIndicatorPair">
          <Trend kind="prices" points={metrics.prices} />
          <Trend kind="change" points={metrics.change} />
        </div>
        <p className="an-note">
          名目GDPは各地の決算価格で評価します。実質GDPは財の品質を調整して財・サービスを基準価格で評価し、大学・研究所の支出には各拠点のCPIを使います。
          {recentNote}
          {priceNote}
        </p>
      </div>
    )
  if (trade)
    return (
      <div className="an nationalAccounts">
        {!externalTradeSummary && (
          <TradeSummary world={w} scope={scope} id={id} />
        )}
        <Agreements world={w} scope={scope} id={id} />
        {w.tradeRecord && (
          <section>
            <h3>国際取引の累計</h3>
            <p className="an-note">
              {date(w.tradeRecord.since)}{' '}
              から現在までに成立した取引の実額です。国内輸送や無償の補給は輸出入に含みません。
            </p>
            <table>
              <thead>
                <tr>
                  <th>区分</th>
                  <th>成立件数</th>
                  <th>累計額（Cr）</th>
                  <th>最終取引日</th>
                </tr>
              </thead>
              <tbody>
                {(
                  [
                    ['輸入', w.tradeRecord.imports[id]],
                    ['輸出', w.tradeRecord.exports[id]],
                  ] as const
                ).map(([label, row]) => (
                  <tr key={label}>
                    <td>{label}</td>
                    <td>{(row?.count ?? 0).toLocaleString('ja-JP')} 件</td>
                    <td>{money(row?.amount ?? 0)}</td>
                    <td>{row ? date(row.last) : '記録なし'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
        <h3>直近の国際取引</h3>
        <Transactions w={w} scope={scope} id={id} goNation={goNation} />
      </div>
    )
  const globalGDP = solarGDP(w)
  return (
    <div className="an nationalAccounts">
      {series && (
        <>
          <div className="an-tools">
            <strong>{active.name}</strong>
            {scope === 'base' && (
              <button className="an-action" onClick={() => openBase(active.id)}>
                拠点を見る
              </button>
            )}
            <span>
              {a?.residents == null ? '現在人口' : '決算時人口'}　
              {headcount(residents(active))}
            </span>
            <span>
              年換算額（Cr）
              {w.accountsDay !== undefined && (
                <time>
                  {date(w.accountsDay)}{' '}
                  {w.accountsDay === START_DAY ? '初期推計' : '集計'}
                </time>
              )}
            </span>
          </div>
          <div className="acctKPIs">
            {[
              ['名目GDP', money(a?.gdp)],
              ['実質GDP', money(a?.real)],
              ['GDPデフレーター', fmt(series.deflator)],
              [
                '名目成長率・前年比',
                series.nominalGrowth == null
                  ? '未集計'
                  : percent(series.nominalGrowth),
              ],
              [
                '実質成長率・前年比',
                series.growth == null ? '未集計' : percent(series.growth),
              ],
              [
                'インフレ率（CPI）・前年比',
                series.inflation == null ? '未集計' : percent(series.inflation),
              ],
              ['消費者物価指数（CPI）', fmt(series.cpi ?? undefined)],
              ['1人当たり名目GDP', money(perPerson(active))],
              [
                '1人当たり実質GDP',
                money(
                  a && residents(active)
                    ? a.real / residents(active)!
                    : undefined,
                ),
              ],
              [
                '貿易収支（輸出 − 輸入）',
                money(a ? a.exports - a.imports : undefined),
              ],
              ['対外依存度', percent(tradeRatio(a))],
              ['太陽系の名目GDP', money(globalGDP)],
              [
                '名目GDPシェア',
                percent(
                  a && globalGDP != null && globalGDP > 0
                    ? a.gdp / globalGDP
                    : undefined,
                ),
              ],
            ].map(([title, value]) => (
              <div key={title}>
                {title}
                <b>{value}</b>
              </div>
            ))}
          </div>
          <p className="an-note">
            {averaged ? annualNote : recentNote} GDPデフレーターの前年比{' '}
            <strong>{percent(series.deflatorGrowth)}</strong>{' '}
            は名目・実質成長率から求めます。インフレ率は家計が購入する10品目のCPIで測ります。
          </p>
          {bank && (
            <section>
              <h3>
                民間投資と銀行　
                <span data-term="信用収縮" tabIndex={0}>
                  {bank.crisis ? '信用収縮中' : '通常融資'}
                </span>
              </h3>
              <div className="acctKPIs">
                {[
                  ['預金残高', money(bank.deposits)],
                  ['機関投資家からの借入', money(bank.funding ?? 0)],
                  ['自己資本', money(bank.equity)],
                  ['国内融資残高', money(bank.loans)],
                  [
                    'うち住宅ローン',
                    money(
                      bank.book.reduce(
                        (sum, l) => sum + (l.home ? l.balance : 0),
                        0,
                      ),
                    ),
                  ],
                  ['貸出金利・年率', percent(bank.rate)],
                  ['海外出資残高', money(bank.foreign)],
                  ['出資収益', money(bank.returns)],
                  ['国内設備投資', money(bank.investment)],
                  ['貸倒償却', money(bank.writeOff)],
                ].map(([label, value]) => (
                  <div key={label}>
                    {label}
                    <b>{value}</b>
                  </div>
                ))}
              </div>
              <p className="an-note">
                金額はCr。残高と金利は直近の銀行決算時点です。設備投資は銀行融資を使った増設の総額で、出資収益・貸倒償却とともに直近90日分です。信用収縮中は新規の融資を停止します。
              </p>
            </section>
          )}
          {scope !== 'nation' && (
            <>
              <h3>{scopes[scope]}別の比較（年換算 Cr）</h3>
              <Ranking
                rate={rate}
                rows={rows}
                active={active}
                scope={scope}
                choose={choose}
              />
            </>
          )}
          {!part && <Trend points={points} />}
          <div className="acctLedger">
            {[
              ['生産額', a?.gross],
              ['中間投入額', a?.intermediate],
              ['輸出額', a?.exports],
              ['輸入額', a?.imports],
              ['販売利益', a?.profit],
              ['輸入関税', a?.customs],
            ].map(([label, value]) => (
              <span key={label}>
                {label} <b>{money(value as number | undefined)}</b>
              </span>
            ))}
          </div>
          <details className="an-note">
            <summary>集計方法と単位</summary>
            1期（30日）あたりの生産額から中間投入額を引き、年換算します。名目は各地の決算価格で評価します。実質は財に共通の基準価格（新規ゲームでは2026年初回決算の地球価格、従来のセーブでは旧基準）を使い、8種のサービスは開始時の共通単価で提供量を評価し、研究・大学支出は拠点のCPIで調整します。GDPデフレーターは名目÷実質×100で、100未満なら実質が名目を上回ります。1人当たりの値には決算時の居住人口を使い、旧記録で不明な場合は活動中の拠点の現在人口を使います。
            {priceNote}
            対外依存度は輸出額と輸入額の合計を名目GDPで割った値です。輸出入は国境を越えた取引に限り、販売利益には国内取引も含みます。集計前や比較できない値は「―」または「未集計」で示します。
          </details>
        </>
      )}
    </div>
  )
}
