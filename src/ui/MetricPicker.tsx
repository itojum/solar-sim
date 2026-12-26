import { Combo } from './Combo'

// A long list of measures folds into one searchable field, so the controls
// stay on a single line above the chart.
export function MetricPicker({
  labels,
  value,
  onChange,
}: {
  labels: readonly string[]
  value: number
  onChange: (index: number) => void
}) {
  return (
    <label className="metricPicker">
      <span>指標</span>
      <Combo
        aria-label="グラフの指標"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      >
        {labels.map((label, i) => (
          <option key={label} value={i}>
            {label}
          </option>
        ))}
      </Combo>
    </label>
  )
}
