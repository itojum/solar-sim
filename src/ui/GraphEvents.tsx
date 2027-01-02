import { useMemo, useState, type ReactNode } from 'react'
import type { HistoryEvent, World } from '../sim/types'
import { topics, type Topic } from '../worker/history'
import { HistoryDialog } from './Chronicle'
import {
  markers,
  markLimit,
  Markers,
  MarkerLegend,
  noMarkers,
  graphEvents,
} from './graphMarkers'
const none: ReturnType<typeof graphEvents> = { points: [], omitted: 0 }

export function GraphEvents({
  w,
  years,
  subject,
  end,
  enabled,
  jump,
  children,
}: {
  w: World
  years: number
  subject?: string
  end?: number
  enabled: boolean
  jump: (e: HistoryEvent) => void
  children: ReactNode
}) {
  const [popup, setPopup] = useState<HistoryEvent[]>()
  const [hidden, hide] = useState(false)
  const { points, omitted } = useMemo(
    () => (enabled ? graphEvents(w, years, subject, end) : none),
    [enabled, w, years, subject, end],
  )
  const plugins = useMemo(
    () => (!hidden && points.length ? [markers(points, setPopup)] : noMarkers),
    [hidden, points],
  )
  const kinds = useMemo(() => new Set(points.map((p) => p.topic)), [points])
  return (
    <Markers.Provider value={plugins}>
      <MarkerLegend.Provider
        value={
          !!points.length && (
            <div className="plotLegend">
              <button
                className="stateSwitch"
                role="switch"
                aria-checked={!hidden}
                onClick={() => hide(!hidden)}
              >
                <i aria-hidden="true" />
                転換点の印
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
                    {omitted > 0 &&
                      `重要な${markLimit}件だけを表示（ほか${omitted.toLocaleString('ja-JP')}件は年表）。`}
                  </span>
                </>
              )}
            </div>
          )
        }
      >
        {children}
      </MarkerLegend.Provider>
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
