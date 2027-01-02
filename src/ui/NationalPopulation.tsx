import { useCountryComparison } from './CountryComparison'
import { useMemo, useState } from 'react'
import { LineChart, type Line } from './LineChart'
import { MetricPicker } from './MetricPicker'
import type { Save, Sample } from '../worker/types'
import { START_DAY } from '../sim/core'
import { FlagName } from './common'
import { headcount } from './credits'
import './research.css'

const labels = [
  '居住人口',
  '出生率',
  '死亡率',
  '転入率',
  '転出率',
  '自然増減率',
  '純移動率',
  '平均寿命',
  '健康寿命',
  '年齢調整死亡率',
]
export function populationComparison(series: Sample[], metric: number) {
  return series
    .filter((p) => p.closing || p.day === START_DAY)
    .map((p) => {
      const values: Record<string, number> = {}
      if (metric === 0) {
        for (const [id, row] of Object.entries(p.data))
          if (row[0] > 0) values[id] = row[0]
      } else if (
        metric >= 7 ||
        (!p.annual?.legacyFlows && p.day - START_DAY >= 360)
      ) {
        const residents: Record<string, number> = {}
        for (const entry of Object.values(p.research ?? {})) {
          const id = entry[0],
            counts = entry[10]
          if (!counts) continue
          if (metric >= 7) {
            const health = entry[11]
            if (!health) continue
            residents[id] = (residents[id] ?? 0) + counts[0]
            values[id] = (values[id] ?? 0) + health[metric - 7] * counts[0]
            continue
          }
          residents[id] = (residents[id] ?? 0) + counts[0]
          const change =
            metric === 5
              ? counts[2] - counts[3]
              : metric === 6
                ? counts[4] - counts[5]
                : counts[metric + 1]
          values[id] = (values[id] ?? 0) + change
        }
        for (const id in values)
          if (!residents[id]) delete values[id]
          else
            values[id] =
              (values[id] / residents[id]) *
              (metric === 9 ? 0.001 : metric >= 7 ? 0.01 : 1000)
      }
      return { day: p.day, values }
    })
}
export function NationalPopulation({ save }: { save: Save }) {
  const [metric, change] = useState(0)
  const { countries, picker, remove } = useCountryComparison(save.world)
  const [hover, inspect] = useState<number>()
  const rows = useMemo(
    () => populationComparison(save.series, metric),
    [save.series, metric],
  )
  const point = rows[hover ?? -1] ?? rows.at(-1)
  const format = (n?: number) =>
    n == null
      ? '—'
      : metric
        ? n.toFixed(2) + (metric === 7 || metric === 8 ? '年' : '‰')
        : headcount(n)
  const { days, lines } = useMemo(
    () => ({
      days: rows.map((r) => r.day),
      lines: countries.map<Line>(({ id, name, color }) => ({
        key: id,
        name,
        label: name,
        color,
        values: rows.map((r) => r.values[id] ?? null),
      })),
    }),
    [rows, countries],
  )
  const suffix = !metric ? '' : metric === 7 || metric === 8 ? '年' : '‰'
  return (
    <section className="rs">
      <div className="an-tools chartTools">
        <MetricPicker labels={labels} value={metric} onChange={change} />
        {picker}
      </div>
      <LineChart
        title={'国別の' + labels[metric]}
        unit={!metric ? '人' : suffix === '年' ? '年' : '1,000人あたり（‰）'}
        days={days}
        lines={lines}
        format={(n) => format(n)}
        suffix={suffix}
        integer={!metric}
        close={metric >= 7}
        onHover={inspect}
        gap={
          metric && metric < 7 ? '最初の12期は率を算出できません' : undefined
        }
        waiting={
          countries.length
            ? '決算記録を収集中です。率の比較には12期分の記録が必要です。'
            : '比較する国を選択してください。'
        }
        legend={
          <div className="populationKey">
            {countries.map((f) => (
              <button
                key={f.id}
                aria-pressed
                title="比較から外す"
                onClick={() => remove(f.id)}
              >
                <i className="keyLine" style={{ background: f.color }} />
                <FlagName f={f} /> ×<b>{format(point?.values[f.id])}</b>
              </button>
            ))}
          </div>
        }
      />
      <small>
        国名を検索して追加し、凡例の国名で比較から外します。寿命と年齢調整死亡率は各拠点の推計を人口で加重平均します。移動・出生・死亡の各率は年内の合計人数を1年分に換算し、決算時人口1,000人あたりで表示。転入・転出には国内の拠点間移動、入植、避難を含みます。合併や独立でも所属人口は変化します。記録のない期間は空白です。
      </small>
    </section>
  )
}
