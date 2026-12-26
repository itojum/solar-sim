import { useMemo, useState, type ReactNode } from 'react'
import type { HistoryEvent, World } from '../sim/types'
import { topics, type Topic } from '../worker/history'
import { HistoryDialog } from './Chronicle'
import { markers, Markers, noMarkers, graphEvents } from './graphMarkers'
export function GraphEvents({
  w,
  years,
  subject,
  enabled,
  jump,
  children,
}: {
  w: World
  years: number
  subject?: string
  enabled: boolean
  jump: (e: HistoryEvent) => void
  children: ReactNode
}) {
  const [popup, setPopup] = useState<HistoryEvent[]>()
  const [hidden, hide] = useState(false)
  const points = useMemo(
    () => (enabled ? graphEvents(w, years, subject) : []),
    [enabled, w, years, subject],
  )
  const plugins = useMemo(
    () => (!hidden && points.length ? [markers(points, setPopup)] : noMarkers),
    [hidden, points],
  )
  const kinds = useMemo(() => new Set(points.map((p) => p.topic)), [points])
  return (
    <Markers.Provider value={plugins}>
      {!!points.length && (
        <div className="plotLegend">
          <button
            className="stateSwitch"
            role="switch"
            aria-checked={!hidden}
            onClick={() => hide(!hidden)}
          >
            <i aria-hidden="true" />
            転換点の印: {hidden ? '非表示' : '表示中'}
          </button>
          {!hidden && (
            <>
              {(Object.keys(topics) as Topic[])
                .filter((topic) => kinds.has(topic))
                .map((topic) => (
                  <span key={topic} style={{ color: topics[topic][1] }}>
                    ◆ {topics[topic][0]}
                  </span>
                ))}
              <span>
                印を押すと記録を表示。数字は件数
                {kinds.has('intervention') ? '、破線は介入日' : ''}。
              </span>
            </>
          )}
        </div>
      )}
      {children}
      {popup && (
        <HistoryDialog
          title="この時期の転換点と介入"
          entries={popup}
          jump={jump}
          close={() => setPopup(undefined)}
        />
      )}
    </Markers.Provider>
  )
}
