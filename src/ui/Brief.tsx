import type { Signal } from './briefing'
import './brief.css'

// One thin line. The colour alone carries the state; the band behind it is
// available on hover and to screen readers.
export function Brief({ signals }: { signals: Signal[] }) {
  if (!signals.length) return null
  return (
    <dl className="brief" aria-label="主要指標">
      {signals.map((s) => (
        <div key={s.key} data-level={s.level} title={s.band} tabIndex={0}>
          <dt>{s.label}</dt>
          <dd>{s.value}</dd>
        </div>
      ))}
    </dl>
  )
}
