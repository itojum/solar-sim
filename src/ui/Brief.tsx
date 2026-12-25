import { verdict, type Signal } from './briefing'
import './brief.css'

const words = { good: '順調', warn: '注意', bad: '危機' }
export function Brief({ signals }: { signals: Signal[] }) {
  if (!signals.length) return null
  const { level, word, text } = verdict(signals)
  return (
    <section
      className="brief"
      data-level={level ?? 'none'}
      aria-label="状態の要約"
    >
      <div className="briefState">
        <b>{word}</b>
        <p>{text}</p>
      </div>
      <dl>
        {signals.map((s) => (
          <div key={s.key} data-level={s.level ?? 'none'} title={s.band}>
            <dt>{s.label}</dt>
            <dd>
              {s.value}
              {s.level && <small>{words[s.level]}</small>}
            </dd>
          </div>
        ))}
      </dl>
      <details>
        <summary>判定の目安</summary>
        <p>
          {signals
            .filter((s) => s.band)
            .map((s) => s.label + ': ' + s.band)
            .join(' ／ ')}
          。画面表示用の目安で、国家の判断や計算には使いません。
        </p>
      </details>
    </section>
  )
}
