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
    <div
      className="an-switch metricPicker"
      role="group"
      aria-label="グラフの指標"
    >
      {labels.map((label, i) => (
        <button
          key={label}
          aria-pressed={value === i}
          onClick={() => onChange(i)}
        >
          {label}
        </button>
      ))}
    </div>
  )
}
