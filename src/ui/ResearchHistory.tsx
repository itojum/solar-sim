import { NationalPopulation } from './NationalPopulation'
import { useRef, useState, useMemo, useEffect } from 'react'
import uPlot from 'uplot'
import type { Save } from '../worker/types'
import { START_DAY } from '../sim/core'
import {
  researchTotals,
  populationFlows,
  healthFlows,
} from '../sim/researchHistory'
import { date } from './common'
import { headcount, percentPoints } from './credits'
import { useMarkers } from './graphMarkers'
import './research.css'

const researchLabels = [
  '研究者数',
  '研究費対GDP比',
  '新方式の稼働率',
  '使用した財の輸送費率',
  '輸入額対GDP比',
]
const researchNotes = [
  '研究所の実雇用人数。大学教員は含みません。',
  '各拠点の研究所・大学の実支出を年換算し、名目GDPで割ります。',
  '稼働能力全体のうち、初期世代から更新した設備で稼働中の割合。',
  '使用した財の評価額に対する、原料から引き継いだ輸送費の割合。',
  '年換算した輸入額の名目GDPに対する比率。',
]
const healthLabels = [
  '医療普及率',
  '費用による未受診',
  '供給不足による未受診',
  '保障対象率',
  '平均寿命',
  '健康寿命',
  '死亡率',
  '年齢調整死亡率',
]
const healthNotes = [
  '必要な医療のうち、実際に利用できた量の割合です。',
  '必要な医療のうち、家計と保険の予算で注文できなかった割合です。',
  '必要な医療のうち、注文後に供給されなかった割合です。',
  '居住者のうち、医療保障を受けられる人の割合です。',
  '現在の年齢別死亡率が続く場合の出生時余命です。各拠点の推計を人口で加重平均します。',
  '健康に過ごせる期間の推計です。各拠点の推計を人口で加重平均します。',
  '直近360日間の死亡を年換算し、決算時人口1,000人あたりで示します。封鎖と欠乏による死亡を含みます。',
  '2026年の年齢構成を基準にそろえた年間死亡率です。',
]
type HistoryProps = {
  health?: boolean
  population?: boolean
  save: Save
  scope: string
  id: string
}
export function ResearchHistory(props: HistoryProps) {
  const [compare, setCompare] = useState(false)
  if (!props.population || props.scope !== 'world')
    return <MetricHistory {...props} />
  return (
    <div className="rs">
      <nav>
        <button aria-pressed={!compare} onClick={() => setCompare(false)}>
          世界全体
        </button>
        <button aria-pressed={compare} onClick={() => setCompare(true)}>
          国別比較
        </button>
        <a
          className="sampleReport"
          target="_blank"
          rel="noopener"
          href="/reports/population36.html"
        >
          死亡率改定前後の人口推移 ↗
        </a>
      </nav>
      {compare ? (
        <NationalPopulation save={props.save} />
      ) : (
        <MetricHistory {...props} />
      )}
    </div>
  )
}
function MetricHistory({
  health = false,
  population = false,
  save,
  scope,
  id,
}: HistoryProps) {
  const labels = health
    ? healthLabels
    : population
      ? [
          '自然増減',
          '純移動',
          '出生',
          '死亡',
          '転入',
          '転出',
          '65歳以上の割合',
          '平均寿命',
          '健康寿命',
          '年齢調整死亡率',
        ]
      : researchLabels
  const note = health
    ? healthNotes
    : population
      ? [
          '出生から死亡を引いた人数。',
          '転入から転出を引いた人数。',
          '出生数。',
          '封鎖・欠乏による死亡を含む死亡数。',
          '入植・避難を含む到着人数。',
          '観光を除く出発人数。',
          '総人口に占める高齢者の割合。',
          '現在の年齢別死亡率が続くと仮定した出生時の平均余命。拠点ごとの推計を人口で加重平均します。',
          '健康に生活できる年数の推計。各拠点の推計を人口で加重平均します。',
          '各地の年齢構成を同一の基準に揃えた年間死亡率（千人あたり）。',
        ]
      : researchNotes
  const [metric, choose] = useState(0)
  const percentage = population ? metric === 6 : metric !== 0
  const [hover, set] = useState<number>()
  const el = useRef<HTMLDivElement>(null)
  const plugins = useMarkers()
  const rows = useMemo(
    () =>
      save.series.flatMap((s) =>
        s.research
          ? [
              {
                day: s.day,
                values: (health
                  ? healthFlows
                  : population
                    ? populationFlows
                    : researchTotals)(s.research, scope, id),
              },
            ]
          : [],
      ),
    [save.series, scope, id, population, health],
  )
  const value = (row?: (typeof rows)[number]) =>
    health && metric === 6 && row && row.day - START_DAY < 360
      ? null
      : (row?.values[metric] ?? null)
  const at = rows[hover ?? -1] ?? rows.at(-1)
  const format = (x?: number | null) =>
    x == null
      ? '—'
      : health
        ? metric < 4
          ? percentPoints(x)
          : x.toFixed(2) + (metric < 6 ? '年' : '‰')
        : population && metric >= 7
          ? x.toFixed(2) + (metric === 9 ? '‰' : '年')
          : percentage
            ? percentPoints(x)
            : headcount(x)
  useEffect(() => {
    const root = el.current
    if (!root || rows.length < 2) return
    const size = () => ({ width: Math.max(20, root.clientWidth), height: 300 })
    const axis = { stroke: '#95adc0', grid: { stroke: '#20364b' } }
    const chart = new uPlot(
      {
        ...size(),
        plugins,
        legend: { show: false },
        scales: { x: { time: false } },
        axes: [
          { ...axis, space: 112, values: (_, xs) => xs.map((x) => date(x)) },
          {
            ...axis,
            size: 90,
            values: (_, ys) => ys.map((x) => format(x)),
          },
        ],
        series: [
          {},
          {
            label: labels[metric],
            stroke: '#61dcff',
            fill: '#61dcff12',
            width: 2,
            points: { show: rows.length < 12 },
          },
        ],
        hooks: { setCursor: [(p) => set(p.cursor.idx ?? undefined)] },
      },
      [rows.map((r) => r.day), rows.map(value)],
      root,
    )
    const watcher = new ResizeObserver(() => chart.setSize(size()))
    watcher.observe(root)
    return () => {
      watcher.disconnect()
      chart.destroy()
    }
  }, [rows, metric, plugins, percentage, population, health])
  return (
    <section className="rs ctBox">
      <nav>
        {labels.map((x, i) => (
          <button key={x} aria-pressed={i === metric} onClick={() => choose(i)}>
            {x}
          </button>
        ))}
        {health && scope === 'world' && (
          <a
            className="sampleReport"
            target="_blank"
            rel="noopener"
            href="/reports/health37.html"
          >
            医療改定前後の200年間を比較 ↗
          </a>
        )}
      </nav>
      <h3>
        {labels[metric]}　{format(value(at))} <time>{at && date(at.day)}</time>
      </h3>
      {rows.length < 2 ? (
        <p>決算2期分の記録が揃うとグラフを表示します。</p>
      ) : (
        <div ref={el} />
      )}
      <small>
        {note[metric]} {health && metric < 4 && '各決算の直近30日分です。'}
        {health && metric === 6 && '最初の12期がそろうまで表示されません。'}
        {population && metric < 6
          ? '直近12期（開始直後は経過した決算分）の合計。'
          : ''}
        集計時点の所属で計算します。
      </small>
    </section>
  )
}
