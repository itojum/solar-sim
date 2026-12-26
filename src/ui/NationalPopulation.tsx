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
      } else if (metric >= 7 || p.day - START_DAY >= 360) {
        const residents: Record<string, number> = {}
        for (const entry of Object.values(p.research ?? {})) {
          const id = entry[0],
            counts = entry[10]
          if (!counts || !counts[0]) continue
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
          values[id] =
            (values[id] / residents[id]) *
            (metric === 9 ? 0.001 : metric >= 7 ? 0.01 : 1000)
      }
      return { day: p.day, values }
    })
}
export function NationalPopulation({ save }: { save: Save }) {
  const [metric, change] = useState(0)
  const [selected, pick] = useState<string[]>()
  const [hover, inspect] = useState<number>()
  const rows = useMemo(
    () => populationComparison(save.series, metric),
    [save.series, metric],
  )
  const factions = save.world.factions
  const list = useMemo(() => Object.values(factions), [factions])
  const current = useMemo(
    () => list.filter((f) => !f.mergedInto).map((f) => f.id),
    [list],
  )
  const ids = useMemo(
    () =>
      selected ??
      list
        .filter((f) => !f.parentId)
        .slice(0, 8)
        .map((f) => f.id),
    [list, selected],
  )
  const everyone = selected?.join() === current.join()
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
      lines: ids.map<Line>((id) => ({
        key: id,
        name: factions[id]?.name,
        label: factions[id]?.name,
        color: factions[id]?.color,
        values: rows.map((r) => r.values[id] ?? null),
      })),
    }),
    [rows, ids, factions],
  )
  const suffix = !metric ? '' : metric === 7 || metric === 8 ? '年' : '‰'
  return (
    <section className="rs">
      <div className="an-tools chartTools">
        <MetricPicker labels={labels} value={metric} onChange={change} />
        <div className="an-switch" role="group" aria-label="比較する国">
          <button aria-pressed={!selected} onClick={() => pick(undefined)}>
            初期国
          </button>
          <button aria-pressed={everyone} onClick={() => pick(current)}>
            現存国
          </button>
          <button
            aria-pressed={!!selected && !everyone}
            title="凡例の国名で選びます"
            onClick={() => pick([])}
          >
            選んだ国
          </button>
        </div>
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
          ids.length
            ? '決算記録を収集中です。率の比較には12期分の記録が必要です。'
            : '比較する国を選択してください。'
        }
        legend={
          <div className="populationKey">
            {list.map((f) => (
              <button
                key={f.id}
                aria-pressed={ids.includes(f.id)}
                onClick={() =>
                  pick(
                    ids.includes(f.id)
                      ? ids.filter((x) => x !== f.id)
                      : [...ids, f.id],
                  )
                }
              >
                <i className="keyLine" style={{ background: f.color }} />
                <FlagName f={f} />
                <b>{format(point?.values[f.id])}</b>
              </button>
            ))}
          </div>
        }
      />
      <small>
        国名で表示を切り替えます。寿命と年齢調整死亡率は各拠点の推計を人口で加重平均します。移動・出生・死亡の各率は直近360日の人数を決算時人口1,000人あたりで表示。転入・転出には国内の拠点間移動、入植、避難を含みます。合併や独立でも所属人口は変化します。記録のない期間は空白です。
      </small>
    </section>
  )
}
