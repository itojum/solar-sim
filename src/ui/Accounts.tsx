import { GdpValue } from './Breakdown'
import { delta } from './lenses'
import { countryLimit } from './countryLimit'
import { GdpGap } from './GdpGap'
import { Origins } from './Origins'
import { Producers, shares } from './Producers'
import { Note } from './Note'
import {
  creditAmount as fmt,
  fineAmount,
  percentPoints,
  headcount,
  remaining,
} from './credits'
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
  useRef,
  useState,
} from 'react'
import { LineChart, type Line } from './LineChart'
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
import { usePages } from './Pages'
import { Part } from './Part'
import { MetricPicker } from './MetricPicker'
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
          ? '輸出入・貿易収支の推移（年計 Cr）'
          : '名目・実質GDPの推移（年計 Cr）'
  const { days, lines } = useMemo(
    () => ({
      days: points.map((p) => p.day),
      lines: labels.map<Line>((label, i) => ({
        key: label,
        name: label,
        label,
        color: palette[i],
        values: points.map((p) => p.value[i]),
      })),
    }),
    [points, labels],
  )
  const money = !kind
  return (
    <LineChart
      className="acctTrend"
      title={title}
      days={days}
      lines={lines}
      format={(n) => fmt(n) + (kind === 'change' ? '%' : money ? ' Cr' : '')}
      suffix={kind === 'change' ? '%' : ''}
      points={kind === 'change'}
      close={kind === 'prices'}
      gap={kind === 'change' ? '1年前の決算がなく比較できません' : undefined}
      waiting={
        kind === 'prices'
          ? '物価の記録が2回分そろうと推移を表示します。'
          : kind === 'change'
            ? '前年と比較できる決算が2回分そろうと推移を表示します。'
            : trade
              ? '貿易の記録が2回分そろうと推移を表示します。'
              : points.length
                ? '次の集計以降、名目・実質GDPの推移を表示します。'
                : '30日間の生産と取引を集計した後にGDPを表示します。'
      }
    />
  )
}

function TradeTrend({ save, row }: { save: Save; row: Entry }) {
  const points = useMemo(() => {
    const values: TrendPoint[] = []
    const rate = save.world.usdPerCr ?? 1
    const day = save.world.accountsDay
    const current =
      !save.annualView && day != null && day > START_DAY
        ? row.ledger
        : undefined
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
  if (save.annualView)
    return (
      <div className="an nationalAccounts">
        <Trend trade points={points} />
        <Note>
          各年の決算に記録された輸出額・輸入額を合計します。貿易収支は輸出額から輸入額を引いた金額です。
        </Note>
      </div>
    )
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
      <Note>
        貿易収支 ＝ 輸出額 −
        輸入額。納品した30日間の取引を年換算するため、大口の到着前後で振れます。12期移動平均では連続した360日分を使い、年次に間引いた期間は除きます。13回目の決算から切り替えられます。
      </Note>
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
  const { rows: visible, pager } = usePages(
    list,
    scopes[scope],
    sort + '/' + desc,
  )
  return (
    <>
      <div className="an-tools">
        <span>年換算・Cr</span>
        {pager}
      </div>
      <div className="an-scroll acctRanking">
        <table>
          <thead>
            <tr>
              {[scopes[scope], ...ranks.map(([s]) => s)].map((label, i) => (
                <th
                  key={label}
                  aria-sort={
                    sort === i - 1
                      ? desc
                        ? 'descending'
                        : 'ascending'
                      : 'none'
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
            {visible.map((row) => (
              <tr
                className={row.id === active.id ? 'an-current' : ''}
                onClick={() => choose(row.id)}
                key={row.id}
              >
                <td>
                  <button aria-pressed={row.id === active.id}>
                    {row.name}
                  </button>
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
    </>
  )
}

type Summary = ReturnType<typeof productSummary>
export function ProducerRanks({
  world,
  bases,
  item,
  nation,
}: {
  world: World
  bases: Base[]
  item: number
  nation: string
}) {
  const { rows } = shares(world, bases, item)
  if (!rows.length) return <>生産なし</>
  const own = rows.findIndex(({ f }) => f.id === nation)
  const limit = countryLimit(world)
  const top = Math.min(3, limit - (own >= limit ? 1 : 0))
  return (
    <>
      {rows.map(({ f }, i) =>
        i < top || i === own ? (
          <small key={f.id}>
            {i + 1}位 {f.id === nation ? <b>{f.name}（自国）</b> : f.name}
          </small>
        ) : null,
      )}
      {own < 0 && <small>自国は生産なし</small>}
    </>
  )
}

function Products({
  ranking,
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
  ranking?: { world: World; nation: string }
  items: Summary['items']
  ready: boolean
}) {
  const producers =
    ranking && ready ? Object.values(ranking.world.bases) : undefined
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
  const { rows: visible, pager } = usePages(filtered, '品目', group + query)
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
        {pager}
      </div>
      <div className="an-scroll acctItems acctGoods">
        <table aria-label="資源・加工品の在庫と需給">
          <thead>
            <tr>
              <th>品目</th>
              <th>
                在庫量<small>単位</small>
              </th>
              <th>
                残り日数<small>在庫 ÷ 消費</small>
              </th>
              <th>
                {ranking ? (
                  <>
                    産出国順位<small>上位3か国・自国</small>
                  </>
                ) : (
                  <>
                    生産量<small>単位 / 30日</small>
                  </>
                )}
              </th>
              <th>
                消費量<small>単位 / 30日 ・ 下段は中間投入</small>
              </th>
              <th className="acctOutlook">
                予測需要<small>単位 / 30日 ・ 下段は契約受注</small>
              </th>
              <th className="acctOutlook">
                生産計画<small>単位 / 30日</small>
              </th>
              <th>
                域内単価<small>Cr / 単位 ・ 下段は輸送費</small>
              </th>
              <th>
                輸出額<small>Cr / 年</small>
              </th>
              <th>
                輸入額<small>Cr / 年</small>
              </th>
            </tr>
          </thead>
          <tbody>
            {visible.map((p) => {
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
                    {remaining(days)}
                  </td>
                  {ranking ? (
                    <td>
                      {producers ? (
                        <ProducerRanks
                          world={ranking.world}
                          bases={producers}
                          item={p.id}
                          nation={ranking.nation}
                        />
                      ) : (
                        '集計前'
                      )}
                    </td>
                  ) : (
                    <td title={ready ? precise(p.made) : undefined}>
                      {fmt(ready ? p.made : undefined)}
                    </td>
                  )}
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
      <Note title="各列の意味と計算方法">
        在庫は現在の保有量です。生産・消費は1期（30日）あたりの数量、予測需要と生産計画は最新の30日分です。残り日数は在庫量を実績消費量で割って30日を掛けた値です。消費が少なければ長期になり、ゼロなら「―」です。予測需要は注文の成立や実際の購入を保証しません。
        生産・輸入がともにゼロの品目には、予測需要が最大の拠点の現状を表示します。輸入額には国内調達・輸送中の貨物を含みません。品目を選ぶと生産国の割合や補充条件、不足の影響を確認できます。
        予測需要は人口や設備から見込んだ需要を70％、消費の推移を30％として、契約出荷や必要な部材を加えた量です。生産計画は在庫や設備の状況を反映します。域内単価とそのうちの輸送費は目標在庫量で重み付けした平均額（Cr）です。品目名から拠点別の在庫・原価・採算を確認できます。
      </Note>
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
  const project = b.factoryProjects?.find((x) => x.name === factory)
  const delay = project ? factoryDelay(b, f, project) : undefined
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
        {project && (
          <span>
            建設進捗{' '}
            <b>
              {fmt(project.progress)} / {fmt(project.months)} 期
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
              ? remaining((30 * stock) / p.used[item])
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
            {signal.days == null ? '算出不可' : remaining(signal.days) + '分'}
            　／　予測需要で{' '}
            {signal.horizon == null
              ? '算出不可'
              : remaining(signal.horizon) + '分'}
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
  const { rows: shown, pager } = usePages(visible, '品目', mode + query)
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
        {pager}
      </div>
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
            {shown.map((p) => (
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
      <Note>
        累積輸送費は在庫原価のうち、最後の輸送で支払った直接分と、原材料などに含まれる間接分の合計です。在庫原価には仕入代金・関税や製造費が含まれます。在庫原価は在庫量で、販売単価と製造原価は1期あたりの生産量で重み付けしています。生産量がゼロの品目は拠点の単純平均です。単位利益は販売単価から製造原価を引いた目安です。採算割れや材料不足で生産を停止することがあります。在庫や記録がない欄は「―」です。
      </Note>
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
        。原材料や電力などの費用を、製品ごとの必要量と実際の生産量に応じて各産業に配分します。「商業・運輸」は財の売買の差額と運賃です。金額は年換算のCrです。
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
    </section>
  )
}

function creditLabel(score: number) {
  return score > 0 ? '信用良好' : score < 0 ? '要注意' : '標準'
}

function Agreements({ world: w, scope, id }: TradeScope) {
  const rows = useMemo(() => regionalAgreements(w, scope, id), [w, scope, id])
  const [status, filter] = useState('')
  const [query, search] = useState('')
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
  const { rows: shown, pager } = usePages(visible, '契約', status + text)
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
                }}
              />
            </label>
            <Combo
              value={status}
              aria-label="契約の状態"
              onChange={(e) => {
                filter(e.target.value)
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
            {pager}
          </>
        )}
      </div>
      {visible.length > 0 ? (
        <>
          <div className="an-scroll" key={status + text}>
            <table aria-label="供給契約一覧">
              <thead>
                <tr>
                  {[
                    '品目・状態',
                    '売り手 → 買い手',
                    '1回の数量',
                    '契約単価',
                    '契約時 / 出荷時 / 検収時',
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
                {shown.map(([key, a]) => (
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
                      {a.payment ? (
                        <>
                          {a.payment.deposit}% / {a.payment.loading}% /{' '}
                          {a.payment.acceptance}%
                          <small>
                            売り手 {creditLabel(a.payment.seller)} ・ 買い手{' '}
                            {creditLabel(a.payment.buyer)}
                          </small>
                          {!!a.deposit && (
                            <small>次便前金 {money(a.deposit)} Cr</small>
                          )}
                        </>
                      ) : (
                        '―'
                      )}
                    </td>
                    <td>
                      {fmt(a.delivered)} / {fmt(a.ordered)}
                      <small>
                        納入率{' '}
                        {a.ordered > 0 ? percent(a.delivered / a.ordered) : '―'}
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
            契約期間は360日です。満期に需要と納入実績を確認し、更新時に単価と支払割合を見直します。売り手は納入率・採算・滞納、買い手は商社の資金負担と銀行の信用状態で評価します。初便は契約分と出荷分をまとめて払い、未納分は返金します。発注数と納入数は累計です。輸送中の数量は納入数に含みません。国内の契約も表示します。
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
  const nations = usePages(
    [...totals].sort((a, b) => name(a[0]).localeCompare(name(b[0]), 'ja')),
    '取引相手国',
    '',
    countryLimit(w),
  )
  const list = usePages(recent, '取引')
  if (!recent.length)
    return (
      <Part name={scope === 'nation' ? '取引' : ['相手国', '取引']}>
        <p className="an-note">直近の国際取引に該当する記録はありません。</p>
      </Part>
    )
  return (
    <>
      {scope !== 'nation' && (
        <Part name="相手国">
          {nations.pager}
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
                {nations.rows.map(([key, t]) => (
                  <tr key={key}>
                    <td>
                      <button
                        className="an-action"
                        onClick={() => goNation(key)}
                      >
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
        </Part>
      )}
      <Part name="取引">
        {list.pager}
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
              {list.rows.map((d, i) => {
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
      </Part>
    </>
  )
}

function ExternalClaims({ w, id }: { w: World; id: string }) {
  const book = w.external
  if (!book) return null
  const pairs = Object.values(book.pairs).filter(
    (p) => p.seller === id || p.buyer === id,
  )
  if (!pairs.length) return null
  const money = cash(w.usdPerCr)
  const debts = Object.values(book.debts).flat()
  return (
    <section>
      <h3>対外決済と緊急支援</h3>
      <Note>
        輸出国の商社による掛け売りと政府の緊急融資です。輸入国の買掛金と借入金は、それぞれ輸出国の売掛金と貸付金に対応します。残高と延滞額は現在値、その他は記録開始からの累計です。金額はCrで表示します。
      </Note>
      <div className="an-scroll acctItems">
        <table>
          <thead>
            <tr>
              {[
                '輸出国',
                '輸入国',
                '掛け残高',
                '融資残高',
                'うち延滞計',
                '商社の貸倒れ',
                '政府の貸倒れ',
                '輸入国の調達',
                '輸出国の現物援助',
              ].map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pairs.map((p) => {
              let credit = 0,
                loan = 0,
                late = 0
              for (const d of debts)
                if (d.seller === p.seller && d.buyer === p.buyer) {
                  if (d.kind === 'credit') credit += d.balance
                  else loan += d.balance
                  if (d.due <= w.day) late += d.balance
                }
              return (
                <tr key={p.seller + '|' + p.buyer}>
                  <td>{w.factions[p.seller]?.name}</td>
                  <td>{w.factions[p.buyer]?.name}</td>
                  <td>{money(credit)}</td>
                  <td>{money(loan)}</td>
                  <td>{money(late)}</td>
                  <td>{money(p.loss)}</td>
                  <td>{money(p.publicLoss)}</td>
                  <td>{money(p.procurement)}</td>
                  <td>{money(p.gift)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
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
  const [chart, setChart] = useState(0)
  const [consumed, setConsumed] = useState(0)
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
                {['品目別需給', '原価・採算', '消費の生産国'].map((name, i) => (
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
                ranking={
                  scope === 'nation' ? { world: w, nation: id } : undefined
                }
                world={current ?? w}
                bases={active.bases}
                rate={rate}
                pick={pick}
                items={summary.items}
                ready={!!a && w.accountsDay !== START_DAY}
              />
            ) : tab === 1 ? (
              <ProductCosts rate={rate} bases={active.bases} pick={pick} />
            ) : (
              <Origins
                world={w}
                bases={active.bases}
                place={active.name}
                item={consumed}
                pick={setConsumed}
                nation={
                  scope === 'nation'
                    ? id
                    : scope === 'base'
                      ? w.bases[id]?.ownerId
                      : undefined
                }
              />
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
        <div className="an-tools chartTools">
          <MetricPicker
            labels={['GDP', '物価指数', '成長率・インフレ率']}
            value={chart}
            onChange={setChart}
          />
        </div>
        {chart === 0 ? (
          <>
            <Trend points={points} />
            {series && (
              <GdpGap
                day={series.day}
                deflator={series.deflator}
                growth={series.deflatorGrowth}
              />
            )}
          </>
        ) : chart === 1 ? (
          <Trend kind="prices" points={metrics.prices} />
        ) : (
          <Trend kind="change" points={metrics.change} />
        )}
        <Note>
          名目GDPは各地の決算価格で評価します。実質GDPは財の品質を調整し、財・サービスを世界の前年の平均価格で評価して開始時の水準につなぎ（連鎖方式）、大学・研究所の支出には各拠点のCPIを使います。
          {save.annualView
            ? '前年比は集計済みの暦年同士で比較します。'
            : recentNote}
          {priceNote}
        </Note>
      </div>
    )
  if (trade)
    return (
      <div className="an nationalAccounts">
        {!externalTradeSummary && (
          <Part name="収支">
            <TradeSummary world={w} scope={scope} id={id} />
          </Part>
        )}
        <Part name="供給契約">
          <Agreements world={w} scope={scope} id={id} />
        </Part>
        {w.tradeRecord && (
          <Part name="収支">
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
          </Part>
        )}
        <Transactions w={w} scope={scope} id={id} goNation={goNation} />
      </div>
    )
  const globalGDP = solarGDP(w)
  return (
    <div className="an nationalAccounts">
      {series && (
        <>
          <Part name="概況">
            <div className="an-tools acctBasis">
              <span>
                {a?.residents == null ? '現在人口' : '決算時人口'}{' '}
                <b>{headcount(residents(active))}</b>
              </span>
              <span>
                金額はCr・年換算
                {w.accountsDay === START_DAY && '（初期推計）'}
              </span>
              {scope === 'base' && (
                <button
                  className="an-action"
                  onClick={() => openBase(active.id)}
                >
                  拠点を見る
                </button>
              )}
            </div>
            <div className="acctKPIs acctHeadline">
              {(
                [
                  [
                    '名目GDP',
                    a ? (
                      <GdpValue a={a} rate={rate} bases={active.bases}>
                        {money(a.gdp)}
                      </GdpValue>
                    ) : (
                      money(undefined)
                    ),
                    'Cr / 年',
                  ],
                  ['実質GDP', money(a?.real), 'Cr / 年'],
                  [
                    '1人当たり名目GDP',
                    fineAmount((perPerson(active) ?? NaN) * rate),
                    'Cr / 人・年',
                  ],
                  [
                    '貿易収支（輸出 − 輸入）',
                    money(a ? a.exports - a.imports : undefined),
                    'Cr / 年',
                  ],
                ] as const
              ).map(([title, value, unit]) => (
                <div key={title}>
                  <span>{title}</span>
                  <b>
                    {value} <small>{unit}</small>
                    {title === '名目GDP' && series.nominalGrowth != null && (
                      <small
                        title="名目成長率・前年比"
                        className="trend"
                        data-down={series.nominalGrowth < 0}
                      >
                        {' '}
                        {delta(100 * series.nominalGrowth)}
                      </small>
                    )}
                    {title === '実質GDP' &&
                      series.growth != null &&
                      series.growth >= 0 && (
                        <small className="trend" data-down={false}>
                          {' '}
                          {delta(100 * series.growth)}
                        </small>
                      )}
                  </b>
                </div>
              ))}
            </div>
            <div className="acctKPIs acctMinor">
              {[
                ['消費者物価指数（CPI）', fmt(series.cpi ?? undefined)],
                ['GDPデフレーター', fmt(series.deflator)],
                [
                  '1人当たり実質GDP',
                  money(
                    a && residents(active)
                      ? a.real / residents(active)!
                      : undefined,
                  ) + ' Cr',
                ],
                [
                  'サービス業の名目GDP比',
                  percent(
                    a && a.gdp > 0 && a.services != null
                      ? a.services / a.gdp
                      : undefined,
                  ),
                ],
                [
                  'うち情報通信・金融・教育研究の名目GDP比',
                  percent(
                    a && a.gdp > 0 && a.knowledge != null
                      ? a.knowledge / a.gdp
                      : undefined,
                  ),
                ],
                ['対外依存度', percent(tradeRatio(a))],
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
                  <span>{title}</span>
                  <b>{value}</b>
                </div>
              ))}
            </div>
            <Note>
              {averaged ? annualNote : recentNote} GDPデフレーターの前年比{' '}
              <strong>{percent(series.deflatorGrowth)}</strong>{' '}
              は名目・実質成長率から求めます。インフレ率は家計が購入する10品目のCPIで測ります。
            </Note>
          </Part>
          <Part name="投資・銀行">
            {scope === 'nation' && <ExternalClaims w={w} id={id} />}
            {!bank && scope === 'nation' && (
              <p className="an-note">銀行の決算はまだありません。</p>
            )}
            {bank && (
              <section>
                <h3>民間投資と銀行</h3>
                <div className="acctKPIs">
                  {[
                    ['預金残高', money(bank.deposits)],
                    ['機関投資家からの借入', money(bank.funding ?? 0)],
                    ['自己資本', money(bank.equity)],
                    ['国内融資残高', money(bank.loans)],
                    [
                      'うち商社の仕入れ融資',
                      money(
                        bank.book.reduce(
                          (sum, l) =>
                            sum + (l.merchant !== undefined ? l.balance : 0),
                          0,
                        ),
                      ),
                    ],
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
                      <span>{label}</span>
                      <b>{value}</b>
                    </div>
                  ))}
                </div>
                <p className="an-note">
                  金額はCr。残高と金利は直近の銀行決算時点です。設備投資は銀行融資を使った増設の総額で、出資収益・貸倒償却とともに直近90日分です。信用収縮中は新規投資と住宅ローンを止め、運転資金は返済実績や収益力に応じて融資枠を縮小します。
                </p>
              </section>
            )}
          </Part>
          {scope !== 'nation' && (
            <Part name="比較">
              <Ranking
                rate={rate}
                rows={rows}
                active={active}
                scope={scope}
                choose={choose}
              />
            </Part>
          )}
          {!part && <Trend points={points} />}
          <Part name="概況">
            <div className="acctLedger">
              {[
                ['生産額', a?.gross],
                ['中間投入額', a?.intermediate],
                ['輸出額', a?.exports],
                ['輸入額', a?.imports],
                ['販売利益', a?.profit],
              ].map(([label, value]) => (
                <span key={label}>
                  {label} <b>{money(value as number | undefined)}</b>
                </span>
              ))}
            </div>
            <details className="an-note">
              <summary>集計方法と単位</summary>
              1期（30日）あたりの生産額から中間投入額を引き、年換算します。名目は各地の決算価格で評価します。実質は財と8種のサービスの量を、世界の前年（直前の12期）の平均価格で評価し、開始時の水準につなぎます（連鎖方式）。最初の1年は開始時の地球の価格を使います。研究・大学支出と、商業・運輸の付加価値は拠点のCPIで調整します。GDPデフレーターは名目÷実質×100で、100未満なら実質が名目を上回ります。1人当たりの値には決算時の居住人口を使い、旧記録で不明な場合は活動中の拠点の現在人口を使います。
              {priceNote}
              対外依存度は輸出額と輸入額の合計を名目GDPで割った値です。輸出入は国境を越えた取引に限り、販売利益には国内取引も含みます。集計前や比較できない値は「―」または「未集計」で示します。
            </details>
          </Part>
        </>
      )}
    </div>
  )
}
