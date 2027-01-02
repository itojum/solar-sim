import { NationalPopulation } from './NationalPopulation'
import { useState, useMemo, type ReactNode } from 'react'
import { LineChart } from './LineChart'
import { MetricPicker } from './MetricPicker'
import type { Save } from '../worker/types'
import { START_DAY } from '../sim/core'
import {
  researchTotals,
  populationFlows,
  healthFlows,
} from '../sim/researchHistory'
import { headcount, percentPoints } from './credits'
import './research.css'

const researchLabels = [
  '研究者数',
  '研究費対GDP比',
  '新方式の稼働率',
  '使用した財の輸送費率',
  '輸入額対GDP比',
]
const populationLabels = [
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
const researchNotes = [
  '研究所の実雇用人数。大学教員は含みません。',
  '年内の研究所・大学の実支出を合計し、名目GDPで割ります。',
  '稼働能力全体のうち、初期世代から更新した設備で稼働中の割合。',
  '使用した財の評価額に対する、原料から引き継いだ輸送費の割合。',
  '年内の輸入総額の名目GDPに対する比率。',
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
  '年内の決算期間の死亡を年換算し、決算時人口1,000人あたりで示します。封鎖と欠乏による死亡を含みます。',
  '2026年の年齢構成を基準にそろえた年間死亡率です。',
]
// Every move leaves one settlement and reaches another. Summed over the whole
// system both sides are the same people, apart from those still in transit.
const worldwide = (labels: string[]) =>
  labels.flatMap((label, i) =>
    label === '純移動' || label === '転出'
      ? []
      : [{ i, label: label === '転入' ? '移動者数' : label }],
  )
type HistoryProps = {
  health?: boolean
  population?: boolean
  migration?: ReactNode
  save: Save
  scope: string
  id: string
}
export function ResearchHistory(props: HistoryProps) {
  const [tab, setTab] = useState('推移')
  const world = props.scope === 'world'
  if (!props.population || (!props.migration && !world))
    return <MetricHistory {...props} />
  return (
    <div className="rs">
      <nav>
        <button aria-pressed={tab === '推移'} onClick={() => setTab('推移')}>
          {world ? '世界全体' : '人口推移'}
        </button>
        {props.migration && (
          <button aria-pressed={tab === '移住'} onClick={() => setTab('移住')}>
            移住統計
          </button>
        )}
        {world && (
          <>
            <button
              aria-pressed={tab === '比較'}
              onClick={() => setTab('比較')}
            >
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
          </>
        )}
      </nav>
      {tab === '移住' ? (
        props.migration
      ) : tab === '比較' ? (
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
  const choices =
    population && scope === 'world'
      ? worldwide(populationLabels)
      : (health
          ? healthLabels
          : population
            ? populationLabels
            : researchLabels
        ).map((label, i) => ({ i, label }))
  const note = health
    ? healthNotes
    : population
      ? [
          '出生から死亡を引いた人数。',
          '転入から転出を引いた人数。',
          '出生数。',
          '封鎖・欠乏による死亡を含む死亡数。',
          scope === 'world'
            ? '拠点間を移動して到着した人数。入植・避難・国内の移動を含みます。'
            : '入植・避難を含む到着人数。国内・天体内の拠点間の移動も含みます。',
          '観光を除く出発人数。国内・天体内の拠点間の移動も含みます。',
          '総人口に占める高齢者の割合。',
          '現在の年齢別死亡率が続くと仮定した出生時の平均余命。拠点ごとの推計を人口で加重平均します。',
          '健康に生活できる年数の推計。各拠点の推計を人口で加重平均します。',
          '各地の年齢構成を同一の基準に揃えた年間死亡率（千人あたり）。',
        ]
      : researchNotes
  const [choice, choose] = useState(0)
  const { i: metric, label: title } = choices[choice]
  const percentage = population ? metric === 6 : metric !== 0
  const rows = useMemo(
    () =>
      save.series.flatMap((s) =>
        s.research
          ? [
              {
                day: s.day,
                missing: s.annual?.legacyFlows,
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
  const { days, lines } = useMemo(
    () => ({
      days: rows.map((r) => r.day),
      lines: [
        {
          key: title,
          name: title,
          label: title,
          color: '#61dcff',
          values: rows.map((row) =>
            (health && metric === 6 && row.day - START_DAY < 360) ||
            (row.missing &&
              ((population && metric < 6) || (health && metric === 6)))
              ? null
              : (row.values[metric] ?? null),
          ),
        },
      ],
    }),
    [rows, metric, health, title, population],
  )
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
  const years = health
    ? metric === 4 || metric === 5
    : population && (metric === 7 || metric === 8)
  const mille = health ? metric > 5 : population && metric === 9
  const suffix = mille ? '‰' : years ? '年' : health || percentage ? '%' : ''
  return (
    <section className="rs">
      <div className="an-tools chartTools">
        <MetricPicker
          labels={choices.map((c) => c.label)}
          value={choice}
          onChange={choose}
        />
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
      </div>
      <LineChart
        title={title + 'の推移'}
        unit={
          suffix === '‰'
            ? '1,000人あたり（‰）'
            : suffix || (population ? '人 / 年' : '人')
        }
        days={days}
        lines={lines}
        format={format}
        suffix={suffix}
        integer={!suffix}
        points={suffix === '%'}
        close={years || mille}
        gap={
          health && metric === 6 ? '最初の12期は算出に足りません' : undefined
        }
        waiting="2年分の記録が揃うとグラフを表示します。"
      />
      <small>
        {note[metric]}{' '}
        {health &&
          metric < 4 &&
          '受診状況は年内の合計から、加入率は最終決算から求めます。'}
        {health && metric === 6 && '最初の12期がそろうまで表示されません。'}
        {population && metric < 6 ? '年内の決算分の合計を1年分に換算。' : ''}
        集計時点の所属で計算します。
      </small>
    </section>
  )
}
