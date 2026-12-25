import { useMarkers } from './graphMarkers'
import { corporateRate } from '../sim/tax'
import type { Faction, World } from '../sim/types'
import { Combo } from './Combo'
import { useState, useRef, useEffect, useMemo } from 'react'
import uPlot from 'uplot'
import type { Save } from '../worker/types'
import { term } from '../sim/bonds'
import { fiscalKeys, fiscalValues, type Budget } from '../sim/budget'
import {
  tariff,
  regime,
  stance,
  standardTariff,
  ordinaryTariff,
  tariffPartner,
  treatyInfo,
  emergencyDuty,
} from '../sim/tariff'
import { products } from '../sim/products'
import { YEAR } from '../sim/core'
import { date, FlagName } from './common'
import { creditAmount as fmt } from './credits'
import { FiscalContext } from './FiscalContext'
import './finance.css'

type MoneyField = Exclude<
  keyof Budget,
  'finance' | 'stress' | 'nextIncomeRate' | 'uptake'
>
const metrics = [
  '歳入',
  '歳出',
  '財政収支',
  '関税収入',
  '政府債務',
  '準備金',
  '法人税',
  '利払い',
  '元本減免',
  '国債発行',
  'うち借換',
  '新発債金利',
  '信用プレミアム',
  '上納金収入',
  '交付金収入',
  'インフラ投資受入',
  '上納金支払',
  '交付金支出',
  '属国への投資',
]
const palette = [
  '#61d9ff',
  '#ffad68',
  '#83ebae',
  '#ddacff',
  '#ff808a',
  '#7fbaff',
  '#f7c670',
  '#f7b68c',
  '#ff9393',
  '#79dffa',
  '#e1acff',
  '#86eeb9',
  '#ffb169',
  '#63dfff',
  '#78ebb4',
  '#ffd58a',
  '#f98391',
  '#c9a3fa',
  '#7b9fff',
]
const views = [
  [0, 1],
  [2],
  [3],
  [4, 5],
  [6],
  [7],
  [9, 10],
  [11, 12],
  [8],
  [13, 14, 15],
  [16, 17, 18],
]
const titles = [
  '歳入・歳出',
  '収支',
  '関税収入',
  '債務・準備金',
  '法人税',
  '利払い',
  '国債発行・借換',
  '金利',
  '元本減免',
  '宗主国・属国からの受取',
  '宗主国・属国への支払',
]
const precise = (x: number) =>
  x !== 0 && Math.abs(x) < 0.01
    ? x.toPrecision(3)
    : x.toLocaleString('ja-JP', { maximumFractionDigits: 2 })
type Point = { day: number; v: number[] }
function History({ points, view }: { points: Point[]; view: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const [index, hover] = useState<number>()
  const selected = points[index ?? -1] ?? points.at(-1)
  const fields = views[view]
  const historyPlugins = useMarkers()
  useEffect(() => {
    const node = ref.current
    if (!node || points.length < 2) return
    const size = () => ({ width: node.clientWidth, height: node.clientHeight })
    const axis = {
      stroke: '#a0b4ca',
      grid: { stroke: '#21364d' },
      ticks: { show: false },
      font: '11px sans-serif',
    }
    const plot = new uPlot(
      {
        plugins: historyPlugins,
        ...size(),
        legend: { show: false },
        cursor: { drag: { x: false, y: false } },
        scales: {
          x: { time: false },
          y: {
            range: (_, lo, hi) =>
              lo === 0 && hi === 0
                ? [-1, 1]
                : uPlot.rangeNum(Math.min(0, lo), Math.max(0, hi), 0.12, true),
          },
        },
        axes: [
          { ...axis, space: 100, values: (_, x) => x.map((n) => date(n)) },
          {
            ...axis,
            size: 105,
            space: 44,
            values: (_, y) =>
              y.map((n) => (view === 7 ? precise(n) + '%' : fmt(n))),
          },
        ],
        series: [
          {},
          ...fields.map((i) => ({
            label: metrics[i],
            stroke: palette[i],
            width: 2,
            fill: palette[i] + '0c',
            points: { show: points.length < 6, size: 5 },
          })),
        ],
        hooks: { setCursor: [(p) => hover(p.cursor.idx ?? undefined)] },
      },
      [
        points.map((p) => p.day),
        ...fields.map((i) => points.map((p) => p.v[i])),
      ],
      node,
    )
    const observer = new ResizeObserver(() => plot.setSize(size()))
    observer.observe(node)
    return () => {
      observer.disconnect()
      plot.destroy()
    }
  }, [historyPlugins, points, fields, view])
  return (
    <>
      <div className="finKey">
        <time>{selected && date(selected.day)}</time>
        {fields.map((i) => (
          <span key={i} style={{ color: palette[i] }}>
            ━ {metrics[i]}　{selected ? precise(selected.v[i]) : '—'}
          </span>
        ))}
        <small>
          {view === 7
            ? '% / 年'
            : view === 3
              ? 'Cr'
              : view === 6 || view === 8
                ? 'Cr / 30日'
                : 'Cr / 年'}
        </small>
      </div>
      {points.length >= 2 ? (
        <div
          className="finPlot"
          ref={ref}
          aria-label={titles[view] + 'の推移'}
        />
      ) : (
        <div className="finWaiting">
          30日ごとに決算します。2回目の決算から推移を確認できます。
        </div>
      )}
    </>
  )
}
const incomeRows: [string, MoneyField][] = [
  ['所得税', 'income'],
  ['医療保険料', 'premiums'],
  ['法人税', 'corporate'],
  ['消費税', 'consumption'],
  ['関税', 'customs'],
]
const spendingRows: [string, MoneyField][] = [
  ['社会保障', 'social'],
  ['医療保険給付', 'payouts'],
  ['軍備', 'defense'],
  ['研究開発', 'research'],
  ['インフラ', 'infrastructure'],
  ['移民事業', 'settlement'],
  ['利払い', 'interest'],
  ['企業補助金', 'subsidy'],
]

const receipts: [string, MoneyField][] = [
  ['上納金収入', 'tributeIncome'],
  ['交付金収入', 'grantIncome'],
  ['インフラ投資受入', 'investmentIncome'],
]
const payments: [string, MoneyField][] = [
  ['上納金支払', 'tribute'],
  ['交付金支出', 'grants'],
  ['属国への投資', 'foreignInvestment'],
  ['受入資金の工事費', 'externalWorks'],
]
function budgetRows(b: Budget | undefined, income: boolean) {
  const rows = income ? incomeRows : spendingRows
  if (!b) return rows
  return rows.concat(
    (income ? receipts : payments).filter(([, key]) => (b[key] ?? 0) > 0),
  )
}
function BudgetPie({
  title,
  rows,
  total,
  b,
}: {
  title: string
  rows: [string, MoneyField][]
  total: number
  b?: Budget
}) {
  const [active, pick] = useState<number>()
  const slices = []
  let start = 0
  for (const [label, key] of rows) {
    const value = b?.[key] ?? 0
    const share = total > 0 ? (value / total) * 100 : 0
    slices.push({ key, label, value, share, start })
    start += share
  }
  const selected = active == null ? undefined : slices[active]
  return (
    <section>
      <h3>
        {title}の内訳 <small>年換算・Cr</small>
      </h3>
      <div className="pieLayout">
        <div className="pieChart">
          <svg
            role="img"
            aria-label={title + 'の構成比'}
            viewBox="0 0 120 120"
            onMouseLeave={() => pick(undefined)}
          >
            <circle
              cx={60}
              cy={60}
              r={46}
              fill="none"
              stroke="#23364c"
              strokeWidth={21}
            />
            {slices.map(
              (s, i) =>
                s.share > 0 && (
                  <circle
                    key={s.key}
                    cx={60}
                    cy={60}
                    r={46}
                    fill="none"
                    strokeWidth={active === i ? 25 : 21}
                    stroke={palette[i]}
                    pathLength={100}
                    strokeDasharray={s.share + ' ' + (100 - s.share)}
                    strokeDashoffset={-s.start}
                    transform="rotate(-90 60 60)"
                    opacity={active === undefined || active === i ? 1 : 0.4}
                    onMouseEnter={() => pick(i)}
                  >
                    <title>
                      {s.label +
                        ' ' +
                        precise(s.value) +
                        ' Cr（' +
                        s.share.toFixed(1) +
                        '%）'}
                    </title>
                  </circle>
                ),
            )}
          </svg>
          <div>
            <small>{selected?.label ?? title + '合計'}</small>
            <strong>{b ? fmt(selected?.value ?? total) : '―'}</strong>
          </div>
        </div>
        <div className="pieLegend" onMouseLeave={() => pick(undefined)}>
          {slices.map((s, i) => (
            <div
              key={s.key}
              onMouseEnter={() => pick(i)}
              className={active === i ? 'pieActive' : ''}
            >
              <i style={{ background: palette[i] }} />
              <span>{s.label}</span>
              <b title={b ? precise(s.value) + ' Cr' : ''}>
                {b ? fmt(s.value) : '―'}
              </b>
              <small>{total > 0 ? s.share.toFixed(1) + '%' : '―'}</small>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
function displayBudget(b: Budget | undefined, rate: number) {
  if (!b || rate === 1) return b
  const scaled = { ...b }
  for (const k of Object.keys(scaled) as (keyof Budget)[])
    if (
      k !== 'stress' &&
      k !== 'finance' &&
      k !== 'nextIncomeRate' &&
      k !== 'uptake'
    )
      scaled[k] = (b[k] ?? 0) * rate
  return scaled
}
export function BudgetPies({ f, rate = 1 }: { f: Faction; rate?: number }) {
  const b = displayBudget(f.budget, rate)
  return (
    <div className="budgetPies" aria-label={f.name + 'の歳入・歳出'}>
      <BudgetPie
        title="歳入"
        rows={budgetRows(b, true)}
        total={b?.revenue ?? 0}
        b={b}
      />
      <BudgetPie
        title="歳出"
        rows={budgetRows(b, false)}
        total={b?.spending ?? 0}
        b={b}
      />
      {!b && (
        <p className="an-note">
          最初の30日分の決算が完了すると、歳入・歳出の金額と構成比が表示されます。
        </p>
      )}
    </div>
  )
}

function Items({
  title,
  rows,
  b,
}: {
  title: string
  rows: [string, MoneyField][]
  b?: Budget
}) {
  return (
    <section>
      <h3>{title}</h3>
      {rows.map(([label, k]) => (
        <div key={k}>
          {label}
          <b title={b ? precise(b[k] ?? 0) : ''}>{b ? fmt(b[k] ?? 0) : '—'}</b>
        </div>
      ))}
    </section>
  )
}
function DutyReview({ w, f, item }: { w: World; f: Faction; item: number }) {
  const d = f.duties
  const rate = w.usdPerCr ?? 1
  const adjustment = d?.adjustment[item] ?? 0
  const partner = tariffPartner(w, f)
  const emergency = emergencyDuty(w, f, item)
  const capacity = d?.capacity[item] ?? 0
  const demand = d?.demand[item] ?? 0
  const dependency = d?.dependency[item] ?? 0
  return (
    <section className="finPanel dutyReview" aria-label="関税の決定根拠">
      <div className="dutySteps">
        <div>
          基本税率
          <strong>{precise(standardTariff(f, item) * 100)}%</strong>
          <small>
            {f.policy ?? stance(f)}・{products[item].name}
          </small>
        </div>
        <div>
          品目別補正
          <strong
            style={{
              color:
                adjustment > 0
                  ? palette[1]
                  : adjustment < 0
                    ? palette[2]
                    : undefined,
            }}
          >
            {adjustment > 0 ? '+' : ''}
            {precise(adjustment * 100)}
            <small> ポイント</small>
          </strong>
          <small>
            {adjustment > 0
              ? '国内産業を保護'
              : adjustment < 0
                ? '輸入負担を軽減'
                : '補正なし'}
          </small>
        </div>
        <div>
          通常税率
          <strong style={{ color: palette[0] }}>
            {precise(ordinaryTariff(w, f, item) * 100)}%
          </strong>
          <small>
            {partner ? partner.name + 'との平均' : '協定・制裁の適用前'}
          </small>
        </div>
      </div>
      {d && d.periods > 0 ? (
        <>
          <div className="dutyPeriod">
            <b>{date(d.day)} の見直し</b>
            <span>
              直近{d.periods}期（{30 * d.periods}日）を参照
            </span>
          </div>
          <div className="dutyFactors">
            <div>
              期間中の貿易収支
              <b style={{ color: d.balance < 0 ? palette[4] : palette[2] }}>
                {fmt(d.balance * rate)} Cr
              </b>
              <small>
                GDP {fmt(d.gdp * rate)} Cr ・ 赤字率{' '}
                {d.gdp > 0
                  ? precise((100 * Math.max(0, -d.balance)) / d.gdp) + '%'
                  : '—'}
              </small>
            </div>
            <div>
              輸入依存度
              <b>{precise(dependency * 100)}%</b>
              <div
                className="dutyMeter"
                title="輸入量 ÷（輸入量 ＋ 国内生産量）"
              >
                <i style={{ width: dependency * 100 + '%' }} />
              </div>
            </div>
            <div>
              国内生産能力 ／ 平均内需
              <b>
                {fmt(capacity)} ／ {fmt(demand)} <small>単位 / 30日</small>
              </b>
              <small>
                {demand > 0
                  ? '平均内需の' +
                    precise((capacity * 100) / demand) +
                    '%を生産可能'
                  : '期間中の内需なし'}
              </small>
            </div>
          </div>
        </>
      ) : (
        <p className="an-note">
          見直しデータは未集計です。次の見直しで貿易収支と国内の需給を反映します。
        </p>
      )}
      {emergency && (
        <div className="dutyEvidence">
          <b>
            {partner && emergency === partner.safeguards?.[item]
              ? partner.name + '発動の共通緊急関税'
              : '自国の緊急関税'}
            　最大＋{precise(emergency.rate * 100)}ポイント
          </b>
          <time>{date(emergency.until)} 失効</time>
          <span>
            発動時の直近3期とその前の9期を比較。1期あたりの輸入量は
            {fmt(emergency.baseline)}から{fmt(emergency.recent)}
            へ増加し、国内生産量は{fmt(emergency.outputBefore)}から
            {fmt(emergency.outputNow)}へ減少しました。
          </span>
        </div>
      )}
      <p className="an-note">
        90日ごとに直近最大12期を調べ、貿易赤字の対GDP比が0～8％の範囲で大きいほど産業保護を強めます。輸入依存度が高く国内で代替できる品目は増税、国内供給が足りない品目は減税の対象です。補正の変動は原則1回で最大3ポイント、通常税率は0～55％で必需品は5％が上限です。
      </p>
    </section>
  )
}
function PartnerRate({
  value,
  info,
}: {
  value: number
  info: ReturnType<typeof treatyInfo>
}) {
  const blocked = !Number.isFinite(value)
  return (
    <td>
      <b
        style={{
          color: blocked ? palette[4] : value ? palette[1] : palette[2],
        }}
      >
        {blocked ? '禁輸' : precise(value * 100) + '%'}
      </b>
      {!blocked && info?.treatment && (
        <small>
          {info.emergency > 0 && info.treatment === '協定免税'
            ? '通常分は協定免税'
            : info.treatment}
        </small>
      )}
      {!blocked && info && info.emergency > 0 && (
        <small className="dutyEmergency">
          緊急関税 ＋{precise(info.emergency * 100)}ポイント
          {info.until !== undefined && <time>{date(info.until)} 失効</time>}
        </small>
      )}
    </td>
  )
}

function PartnerTariffs({
  w,
  f,
  nations,
  item,
  goNation,
}: {
  w: World
  f: Faction
  nations: Faction[]
  item: number
  goNation?: (id: string) => void
}) {
  const partners = nations.filter((n) => n.id !== f.id && !n.mergedInto)
  const rate = w.usdPerCr ?? 1
  return (
    <>
      <div className="dutyPeriod">
        <strong>相手国別の最終税率 ・ {products[item].name}</strong>
        {w.treatyDay !== undefined && <span>協定審査 {date(w.treatyDay)}</span>}
      </div>
      <p className="an-note">
        輸入国が到着時に徴収します。優遇貿易協定は選定品目の税率を半減し、自由貿易協定は保護品目を除き無税です。関税同盟の域内と宗主国・属国間は無税です。表の税率には一時的な緊急関税も含みます。
      </p>
      <div className="an-scroll">
        <table className="finTreaties">
          <thead>
            <tr>
              <th>相手国・方針</th>
              <th>自国の貿易収支</th>
              <th>通商関係・協定の理由</th>
              <th>自国の輸入税率</th>
              <th>相手国の輸入税率</th>
            </tr>
          </thead>
          <tbody>
            {partners.map((n) => {
              const incoming = treatyInfo(w, n.id, f.id, item)
              const outgoing = treatyInfo(w, f.id, n.id, item)
              const state = regime(w, n.id, f.id)
              return (
                <tr
                  key={n.id}
                  onClick={goNation ? () => goNation(n.id) : undefined}
                >
                  <td>
                    {goNation ? (
                      <button type="button">
                        <FlagName f={n} />
                      </button>
                    ) : (
                      <FlagName f={n} />
                    )}
                    <small>{n.policy ?? stance(n)}</small>
                  </td>
                  <td>
                    {incoming && incoming.periods > 0 ? (
                      <>
                        <b
                          style={{
                            color:
                              incoming.balance < 0
                                ? palette[4]
                                : incoming.balance > 0
                                  ? palette[2]
                                  : undefined,
                          }}
                        >
                          {incoming.balance > 0 ? '+' : ''}
                          {fmt(incoming.balance * rate)} Cr
                        </b>
                        <small>
                          {incoming.periods}期（{incoming.periods * 30}日）計
                        </small>
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="treatyReason">
                    <b>{state}</b>
                    {incoming ? (
                      <>
                        {incoming.reason !== state && (
                          <small>{incoming.reason}</small>
                        )}
                        {incoming.periods > 0 && (
                          <small>
                            自国 {precise(incoming.benefit)}点 ／ 相手国{' '}
                            {precise(incoming.otherBenefit)}点
                          </small>
                        )}
                      </>
                    ) : (
                      state === '通常通商' && (
                        <small>審査前または取引なし</small>
                      )
                    )}
                  </td>
                  <PartnerRate
                    value={tariff(w, n.id, f.id, item)}
                    info={incoming}
                  />
                  <PartnerRate
                    value={tariff(w, f.id, n.id, item)}
                    info={outgoing}
                  />
                </tr>
              )
            })}
            {!partners.length && (
              <tr>
                <td colSpan={5}>対象となる相手国がありません。</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <p className="an-note">
        90日ごとに両国が協定の利点を評価します。貿易収支は審査期間中に自国が相手国へ輸出した額から輸入額を引いた全品目の合計です。制裁や戦略物資の輸出規制によって、追加課税や禁輸が生じます。
      </p>
    </>
  )
}

type FinanceProps = {
  part?: 'detail' | 'statistics'
  save: Save
  id?: string
  years?: number
  mode?: '財政' | '貿易'
  goNation?: (id: string) => void
}
export function Finance({
  part,
  save,
  id: country,
  years: period,
  mode,
  goNation,
}: FinanceProps) {
  const w = save.world,
    nations = Object.values(w.factions),
    fallbackId = nations[0].id
  const [selected, setId] = useState(fallbackId),
    [view, change] = useState(0),
    [span, range] = useState(10),
    [item, pick] = useState(21)
  const years = period ?? span
  const f = w.factions[country ?? selected] ?? w.factions[fallbackId]
  const rate = w.usdPerCr ?? 1
  const { budget, id } = f
  const b = useMemo(() => displayBudget(budget, rate), [budget, rate])
  const points = useMemo(() => {
    const rows: Point[] = []
    if (mode === '貿易' || part === 'detail') return rows
    const hasFields = (v: number[]) =>
      views[view].every((i) => Number.isFinite(v[i]))
    const convert = (v: number[]) =>
      v.map((x, i) => (i === 11 || i === 12 ? x : x * rate))
    for (const s of save.series) {
      const v = s.fiscal?.[id]
      if (
        v &&
        hasFields(v) &&
        s.day > (rows.at(-1)?.day ?? -Infinity) &&
        (!years || s.day >= w.day - YEAR * years) &&
        s.day < (w.accountsDay ?? w.day)
      )
        rows.push({ day: s.day, v: convert(v) })
    }
    if (budget && w.accountsDay !== undefined) {
      const v = fiscalValues(budget)
      if (hasFields(v)) rows.push({ day: w.accountsDay, v: convert(v) })
    }
    return rows
  }, [save, id, budget, years, w, mode, view, part, rate])
  return (
    <div className="fin">
      <div className="an-tools">
        <strong>{mode === '貿易' ? '通商方針' : '国家財政'}</strong>
        {country === undefined ? (
          <Combo
            value={f.id}
            onChange={(e) => setId(e.target.value)}
            aria-label="財政を表示する国"
          >
            {nations.map((n) => (
              <option key={n.id} value={n.id}>
                {n.name}
              </option>
            ))}
          </Combo>
        ) : (
          <FlagName f={f} />
        )}
        {part !== 'statistics' && (
          <span>
            {mode === '貿易' ? '' : '通商方針　'}
            {f.policy ?? stance(f)}
          </span>
        )}
        <time>
          {w.accountsDay === undefined || !b
            ? '初回決算前'
            : date(w.accountsDay) + ' 決算'}
        </time>
      </div>
      {mode !== '貿易' && (
        <>
          {part !== 'statistics' && (
            <>
              <div className="finHead">
                {[0, 1, 2, 4].map((i) => (
                  <div key={i}>
                    {metrics[i]}
                    <strong
                      style={{
                        color:
                          i === 2 && b && b.balance < 0
                            ? palette[4]
                            : palette[i],
                      }}
                    >
                      {b ? fmt(b[fiscalKeys[i]]) : '—'}
                    </strong>
                    <small>{i === 4 ? 'Cr' : 'Cr / 年'}</small>
                  </div>
                ))}
              </div>
              <p className="an-note">
                <strong>財政収支 ＝ 歳入 − 歳出</strong>
                。税収・医療保険料・政府間の受取額から、社会保障や医療保険給付、軍備、政府間の支払いなどを引いた額です。輸出額と輸入額の差は貿易収支に表れます。貿易が黒字でも、政府の支出が歳入を上回れば財政は赤字です。
              </p>
            </>
          )}
          {part !== 'detail' && (
            <div className="finPanel">
              <div className="an-tools">
                <div className="an-switch">
                  {titles.map((t, i) => (
                    <button
                      key={i}
                      onClick={() => change(i)}
                      aria-pressed={i === view}
                    >
                      {t}
                    </button>
                  ))}
                </div>
                {period === undefined && (
                  <div className="an-switch">
                    {[10, 50, 0].map((y) => (
                      <button
                        key={y}
                        onClick={() => range(y)}
                        aria-pressed={years === y}
                      >
                        {y ? y + '年' : '全期間'}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <History
                points={points}
                view={view}
                key={f.id + '-' + view + '-' + years}
              />
            </div>
          )}
          {part !== 'statistics' && (
            <>
              <FiscalContext faction={f} rate={rate} />
              {budget?.finance && (
                <BondReport
                  budget={budget}
                  rate={rate}
                  day={w.accountsDay ?? w.day}
                />
              )}
              <div className="finColumns">
                <Items
                  b={b}
                  title="歳入内訳（Cr / 年）"
                  rows={budgetRows(b, true)}
                />
                <Items
                  b={b}
                  title="歳出内訳（Cr / 年）"
                  rows={budgetRows(b, false)}
                />
                <section>
                  <h3>財政指標</h3>
                  <div>
                    政府債務 / GDP
                    <b>
                      {b && f.accounts && f.accounts.gdp > 0
                        ? precise((b.debt / (f.accounts.gdp * rate)) * 100) +
                          '%'
                        : '—'}
                    </b>
                  </div>
                  <div>
                    準備金（Cr）<b>{b ? fmt(b.reserves) : '—'}</b>
                  </div>
                  <div>
                    1期あたりの関税（Cr）
                    <b>{b ? precise((b.customs * 30) / YEAR) : '—'}</b>
                  </div>
                  <div>
                    今回の債務減免（Cr）<b>{b ? precise(b.writeOff) : '—'}</b>
                  </div>
                  <div>
                    参考・貿易収支（Cr / 年）
                    <b>
                      {f.accounts
                        ? fmt((f.accounts.exports - f.accounts.imports) * rate)
                        : '—'}
                    </b>
                  </div>
                </section>
              </div>
              <p className="an-note">
                歳入・歳出・収支は選択期間の年換算です。債務と準備金は決算時の残高です。政府は満期の到来に備えて、国債残高とは別に準備金を確保します。
                {b?.investmentIncome
                  ? '宗主国のインフラ投資は全額を工事費に充て、自由に使える財源には含めません。'
                  : ''}
                法人税は黒字の施設ごとに営業利益の
                {corporateRate * 100}
                ％を徴収します。歳出は税収の推移、景気、政府債務、戦争の有無から決めます。債務再編による元本減免は収入に含みません。
              </p>
            </>
          )}
        </>
      )}
      {mode !== '財政' && part !== 'statistics' && (
        <>
          {mode === '貿易' && (
            <div className="finTrade">
              <span>
                関税収入 <b>{b ? fmt(b.customs) + ' Cr / 年' : '—'}</b>
              </span>
              <span>
                実効関税率{' '}
                <b>
                  {f.accounts && f.accounts.imports > 0
                    ? precise((100 * f.accounts.customs) / f.accounts.imports) +
                      '%'
                    : '輸入なし'}
                </b>
              </span>
              <span>
                関税同盟{' '}
                <b>
                  {nations
                    .filter(
                      (n) =>
                        n !== f &&
                        !n.mergedInto &&
                        regime(w, n.id, f.id) === '関税同盟',
                    )
                    .map((n) => n.name)
                    .join('、') || 'なし'}
                </b>
              </span>
            </div>
          )}
          <div className="an-tools">
            <strong>関税と経済制裁</strong>
            <Combo
              aria-label="関税の品目"
              value={item}
              onChange={(e) => pick(+e.target.value)}
            >
              {products.map((x, i) => (
                <option key={i} value={i}>
                  {x.name}
                </option>
              ))}
            </Combo>
            <span>実効関税率は選択期間の関税収入を輸入額で割った値です。</span>
          </div>
          <DutyReview w={w} f={f} item={item} />
          <PartnerTariffs
            w={w}
            f={f}
            nations={nations}
            item={item}
            goNation={goNation}
          />
        </>
      )}
    </div>
  )
}

function BondReport({
  budget,
  rate,
  day,
}: {
  budget: Budget
  rate: number
  day: number
}) {
  const t = budget.finance!
  const cash = (v: number) => fmt(v * rate)
  const percent = (v: number) => precise(v * 100) + '%'
  const due = [0, 0, 0, 0]
  let next = Infinity
  for (const lot of t.lots) {
    const days = lot.due - day
    const bucket = days <= 90 ? 0 : days <= 360 ? 1 : days <= 720 ? 2 : 3
    next = Math.min(next, lot.due)
    for (const id in lot.claims) due[bucket] += lot.claims[id]
  }
  const warning = t.missed > 0 || budget.writeOff > 0
  return (
    <section className="finPanel bondReport" aria-label="国債と金融">
      <div className="bondTitle">
        <h3>国債と金融</h3>
        <strong className={warning ? 'caution' : ''}>{t.policy}</strong>
        <span>景気対策費　{cash(t.stimulus)} Cr / 年</span>
      </div>
      <div className="bondSummary">
        <div>
          <span>新発債金利・年率</span>
          <b>{percent(t.rate)}</b>
          <small>
            基準金利 {percent(t.baseRate)} ＋ 信用プレミアム{' '}
            {percent(t.premium)}
          </small>
        </div>
        <div>
          <span>今期の国債発行額</span>
          <b>{cash(t.issued)} Cr</b>
          <small>うち借換 {cash(t.refinanced)} Cr</small>
        </div>
        <div>
          <span>今期の満期元本</span>
          <b>{cash(t.maturity)} Cr</b>
          <small>利息支払額 {cash(t.paid)} Cr</small>
        </div>
        <div>
          <span>引受不足額</span>
          <b className={t.shortfall > 0 ? 'caution' : ''}>
            {cash(t.shortfall)} Cr
          </b>
          <small>
            延滞等 {cash(t.missed)} Cr　／　財政危機 {budget.stress} 期連続
          </small>
        </div>
      </div>
      <div className="bondTitle">
        <h4>投資家別の国債保有と受け払い</h4>
        <span>今期30日間・Cr</span>
      </div>
      <div className="an-scroll">
        <table>
          <thead>
            <tr>
              {[
                '投資家',
                '保有残高',
                '購入・借換',
                '元本受取',
                '利息受取',
                '元本減免による損失',
              ].map((label) => (
                <th key={label}>{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {['家計', '企業', '金融機関'].map((name, i) => (
              <tr key={name}>
                <td>
                  <i style={{ background: palette[i] }} />
                  {name}
                </td>
                {[
                  t.principal,
                  t.purchases,
                  t.redeemed,
                  t.coupons,
                  t.losses,
                ].map((row, j) => (
                  <td key={j} title={precise(row[i] * rate) + ' Cr'}>
                    {cash(row[i])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="bondTitle">
        <h4>満期までの期間別元本</h4>
        {Number.isFinite(next) && <span>次回償還日　{date(next)}</span>}
        <span>金融機関の運用資金残高　{cash(t.cash)} Cr</span>
      </div>
      <div className="bondDue">
        {['90日以内', '91〜360日', '361〜720日', '721日以上'].map((name, i) => (
          <div key={name}>
            <span>{name}</span>
            <b>{cash(due[i])} Cr</b>
            <div>
              <i
                style={{
                  width:
                    Math.min(
                      100,
                      (100 * due[i]) / Math.max(1e-12, budget.debt),
                    ) + '%',
                  background: palette[i],
                }}
              />
            </div>
          </div>
        ))}
      </div>
      <p className="an-note">
        新発債は満期{term.toLocaleString('ja-JP')}
        日の固定金利です。物価と雇用で基準金利が変わり、債務負担や戦争、返済遅延で信用プレミアムが上がります。満期の借換は同額を再投資し、元本受取から除きます。歳出の利払いは発生額で、未払い分は翌期の債務に含めます。引受不足時は歳出を抑え、返済困難が12期続くと債務を再編します。
        {t.advance > 0 &&
          '今期の補助金の立替額は' + cash(t.advance) + ' Crです。'}
        {t.escrow > 0 &&
          '受取人不在の元利金' + cash(t.escrow) + ' Crを別途保管中です。'}
      </p>
    </section>
  )
}
