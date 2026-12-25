import { useMarkers } from './graphMarkers'
import { HouseholdPanel } from './HouseholdPanel'
import { useMemo, useState, useRef, useEffect } from 'react'
import uPlot from 'uplot'
import 'uplot/dist/uPlot.min.css'
import { BriefcaseBusiness } from 'lucide-react'
import type { Base } from '../sim/types'
import type { Save } from '../worker/types'
import { date, amount } from './common'
import { headcount, percentPoints } from './credits'
import { laborMetrics, laborTotals, pay } from './businessData'
import './laborStats.css'

const lines = {
  force: ['労働人口', '#65caff'],
  employed: ['雇用者数', '#73e0ba'],
  paidWorkers: ['給与受取人数', '#73e0ba'],
  unemployed: ['失業者数', '#ffb37d'],
  unemployment: ['失業率', '#ffb37d'],
  realWage: ['実質平均月給', '#ffc572'],
  switches: ['転職者数', '#83eed7'],
  wage: ['平均月給', '#79caff'],
  net: ['平均手取り月給', '#6ee3bb'],
  payroll: ['給与総額', '#b1a1fc'],
  incomeTax: ['所得税', '#f3c373'],
} as const
type Metric = keyof typeof lines
const groups: { name: string; keys: Metric[]; unit: string }[] = [
  {
    name: '労働人口・雇用',
    keys: ['force', 'employed', 'unemployed'],
    unit: '人',
  },
  { name: '失業率', keys: ['unemployment'], unit: '%' },
  {
    name: '平均月給',
    keys: ['wage', 'net', 'realWage'],
    unit: 'Cr / 人・30日',
  },
  { name: '転職者数', keys: ['switches'], unit: '人 / 30日' },
  { name: '給与総額', keys: ['payroll'], unit: 'Cr / 30日' },
  { name: '所得税', keys: ['incomeTax'], unit: 'Cr / 30日' },
]
type Point = ReturnType<typeof laborMetrics> & {
  day: number
  realWage: number | null
  switches: number | null
}
type Props = {
  part?: 'detail' | 'statistics'
  save: Save
  bases: Base[]
  id: string
}

const format = (n: number | null | undefined, key: Metric) => {
  if (n == null) return '―'
  if (key === 'unemployment') return percentPoints(n, true)
  if (key === 'realWage' || key === 'wage' || key === 'net')
    return pay(n) + ' Cr'
  if (key === 'incomeTax' || key === 'payroll')
    return (n >= 1e5 ? amount(n) : pay(n)) + ' Cr'
  return headcount(n)
}
function LaborChart({
  points,
  group,
}: {
  points: Point[]
  group: (typeof groups)[number]
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [cursor, hover] = useState<number>()
  const at = points[cursor ?? -1] ?? points.at(-1)
  const count = useMemo(
    () =>
      points.reduce((n, point) => n + Number(point[group.keys[0]] != null), 0),
    [points, group],
  )
  const historyPlugins = useMarkers()
  useEffect(() => {
    const node = ref.current
    if (!node || count < 2) return
    const size = () => ({
      width: Math.max(1, node.clientWidth),
      height: Math.max(1, node.clientHeight),
    })
    const axis = {
      stroke: '#a5b8cd',
      grid: { stroke: '#20364b' },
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
            range: (_, min, max) =>
              max === 0
                ? [0, 1]
                : uPlot.rangeNum(Math.min(0, min), max, 0.1, true),
          },
        },
        axes: [
          { ...axis, space: 108, values: (_, xs) => xs.map((n) => date(n)) },
          {
            ...axis,
            space: 43,
            size: 104,
            values: (_, ys) =>
              ys.map((n) => (Math.abs(n) >= 1e4 ? amount(n) : pay(n))),
          },
        ],
        series: [
          {},
          ...group.keys.map((key) => ({
            label: lines[key][0],
            stroke: lines[key][1],
            width: 2,
            fill: lines[key][1] + '0b',
            points: { show: count < 6, size: 5 },
          })),
        ],
        hooks: { setCursor: [(p) => hover(p.cursor.idx ?? undefined)] },
      },
      [
        points.map((p) => p.day),
        ...group.keys.map((k) => points.map((p) => p[k])),
      ],
      node,
    )
    const observer = new ResizeObserver(() => plot.setSize(size()))
    observer.observe(node)
    return () => {
      observer.disconnect()
      plot.destroy()
    }
  }, [historyPlugins, points, group, count])
  return (
    <>
      <div className="laborLegend">
        <time>{at ? date(at.day) : '集計前'}</time>
        {group.keys.map((k) => (
          <span key={k} style={{ color: lines[k][1] }}>
            ━ {lines[k][0]}　{format(at?.[k], k)}
          </span>
        ))}
        <small>{group.unit}</small>
      </div>
      {count >= 2 ? (
        <div
          ref={ref}
          className="laborGraph"
          aria-label={group.name + 'の推移'}
        />
      ) : (
        <p className="laborWaiting">
          {count === 0 && points.length > 0
            ? 'この指標の計算に必要な人数がいません。'
            : '30日ごとに集計し、2回目の記録から推移を表示します。'}
        </p>
      )}
    </>
  )
}

export function LaborStats({ save, bases, id, part }: Props) {
  const { world, series } = save
  const [view, pick] = useState(0)
  const rate = world.usdPerCr ?? 1
  const latest = laborTotals(bases)
  const current =
    latest &&
    laborMetrics([
      latest[0],
      latest[1],
      latest[2] * rate,
      latest[3] * rate,
      latest[4],
      (latest[5] ?? 0) * rate,
    ])
  // Never reconstruct ownership from today's settlements. An acquired base
  // contributes to the previous country's samples up to the transfer date.
  const points = useMemo(() => {
    const rows: Point[] = []
    if (part === 'detail') return rows
    for (const s of series) {
      const t = s.labor?.[id]
      if (
        !t ||
        t.length < 4 ||
        !t.every((v, i) => Number.isFinite(v) || (i === 4 && v == null)) ||
        s.day <= (rows.at(-1)?.day ?? -Infinity)
      )
        continue
      rows.push({
        day: s.day,
        realWage:
          t[6] != null && (t[4] ?? t[1]) > 0
            ? (t[6] * rate) / (t[4] ?? t[1])
            : null,
        switches: t[7] ?? null,
        ...laborMetrics([
          t[0],
          t[1],
          t[2] * rate,
          t[3] * rate,
          t[4],
          (t[5] ?? 0) * rate,
        ]),
      })
    }
    return rows
  }, [series, id, part, rate])
  const vacant =
    !bases.length || bases.every((b) => b.unmanned || b.status === 'abandoned')
  const group = groups[view]
  return (
    <div className="laborStats">
      <div className="an-tools">
        <strong>
          <BriefcaseBusiness size={18} />
          雇用・賃金
        </strong>
        {part === 'statistics' && (
          <a
            className="sampleReport"
            target="_blank"
            rel="noopener"
            href="/reports/labor38.html"
          >
            世界の労働市場と経済成長を200年間比較 ↗
          </a>
        )}
        <span>
          {current && world.accountsDay != null
            ? date(world.accountsDay) + ' 決算'
            : current
              ? '直近の雇用状況'
              : vacant
                ? '有人拠点なし'
                : '未集計 ・ 次の決算後に表示'}
        </span>
      </div>
      {part !== 'statistics' && (
        <div className="laborSummary">
          {(
            [
              'force',
              'employed',
              'unemployed',
              'unemployment',
              'paidWorkers',
              'wage',
              'net',
              'payroll',
            ] as const
          ).map((key) => {
            const value = current?.[key]
            return (
              <div key={key}>
                <span>
                  {lines[key][0]}
                  {key === 'payroll' && '（30日）'}
                </span>
                <b
                  style={{ color: lines[key][1] }}
                  title={
                    value != null &&
                    ['employed', 'force', 'unemployed', 'paidWorkers'].includes(
                      key,
                    )
                      ? headcount(value, true)
                      : undefined
                  }
                >
                  {format(value, key)}
                </b>
              </div>
            )
          })}
        </div>
      )}
      {part !== 'statistics' && current && (
        <p className="an-note">
          雇用者数と失業者数は採用・解雇を反映した人数です。失業率は失業者数を労働人口で割り、人数は集計後に整数に丸めます。平均表示では各期の人数を平均します。
          {!!current.unemployed &&
            current.unemployment != null &&
            current.unemployment < 0.01 && (
              <strong>
                {' '}
                労働人口 {headcount(current.force, true)} のうち失業者は{' '}
                {headcount(current.unemployed, true)}
                。求人が十分な拠点では、ほぼ全員が採用されることがあります。
              </strong>
            )}
        </p>
      )}
      {part !== 'statistics' && <HouseholdPanel bases={bases} rate={rate} />}
      {part !== 'detail' && (!vacant || points.length > 0) && (
        <section className="laborTrends">
          <div className="an-switch">
            {groups.map(({ name }, i) => (
              <button
                key={name}
                aria-pressed={view === i}
                onClick={() => pick(i)}
              >
                {name}
              </button>
            ))}
          </div>
          <LaborChart points={points} group={group} key={view} />
        </section>
      )}
      <p className="an-note">
        平均月給は給与総額を給与受取人数で割った金額です。手取りは所得税と医療保険料を差し引いた額です。給与受取人数の記録がないときは雇用者数を使います。
        {part !== 'detail' &&
          '実質月給は各拠点の消費者物価指数で調整します。転職者数は同じ拠点の施設間で内定後に移った人数です。国別の推移には各記録時点の領有拠点を使います。記録がない期間は表示しません。'}
      </p>
    </div>
  )
}
