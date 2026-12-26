import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import uPlot from 'uplot'
import 'uplot/dist/uPlot.min.css'
import { date } from './common'
import { axisNumbers } from './credits'
import { logTicks } from './comparisonSeries'
import { useMarkers } from './graphMarkers'
import {
  changeOver,
  coverage,
  dayLabels,
  dayTicks,
  squeezed,
  valueRange,
} from './chartScale'
import './lineChart.css'

// What the page is about and which period was chosen, for every chart in it.
export type ChartScope = { subject?: string; years: number }
export const ChartScope = createContext<ChartScope>({ years: 0 })

export type Line = {
  key: string
  label: ReactNode
  name: string
  color: string
  values: (number | null | undefined)[]
  // Set on comparisons: the subject is drawn heavily, the others recede.
  emphasis?: 'main' | 'other'
}
type Props = {
  title: string
  days: number[]
  lines: Line[]
  // Short unit for the heading. The amounts themselves come from `format`.
  unit?: string
  format: (value: number) => string
  suffix?: string
  integer?: boolean
  // Prices, indices and life expectancy move within a narrow band. Their
  // first view is the closer one, and it says so.
  close?: boolean
  // Rates are compared in points, never as a rate of a rate.
  points?: boolean
  log?: boolean
  // The reader hides the legend when it draws its own, next to the chart.
  legend?: ReactNode | false
  // Why lines may begin later than the first record.
  gap?: string
  waiting?: ReactNode
  tools?: ReactNode
  className?: string
  onHover?: (index?: number) => void
}
const signed = (text: string, n: number) =>
  (n > 0 ? '+' : n < 0 ? '−' : '±') + text.replace(/^[-−]/, '')

export function LineChart({
  title,
  days,
  lines,
  unit,
  format,
  suffix = '',
  integer,
  close = false,
  points = false,
  log = false,
  legend,
  gap,
  waiting,
  tools,
  className = '',
  onHover,
}: Props) {
  const { subject, years } = useContext(ChartScope)
  const box = useRef<HTMLDivElement>(null)
  const [cursor, setCursor] = useState<number>()
  const [zoom, setZoom] = useState<boolean>()
  const plugins = useMarkers()
  const known = useMemo(() => {
    let low = Infinity,
      high = -Infinity,
      count = 0,
      first = days.length
    for (let i = 0; i < days.length; i++) {
      let any = false
      for (const line of lines) {
        const v = line.values[i]
        if (v == null || !Number.isFinite(v)) continue
        any = true
        if (v < low) low = v
        if (v > high) high = v
      }
      if (any) {
        count++
        if (first === days.length) first = i
      }
    }
    return { low, high, count, first }
  }, [days, lines])
  const ready = known.count > 1
  const offer = !log && squeezed(known.low, known.high)
  const near = offer && (zoom ?? close)
  const last = days.length - 1
  const at = cursor != null && cursor <= last ? cursor : last
  const range = days.length ? coverage(days[0], days[last], years) : undefined
  const cut = near && valueRange(known.low, known.high, 240, true, integer).cut

  // Callbacks and formatters are new on every render; the chart must not be.
  const live = useRef({ format, onHover })
  useLayoutEffect(() => {
    live.current = { format, onHover }
  })
  const early = ready && known.first > 0 ? days[known.first] : undefined
  useEffect(() => {
    const node = box.current
    if (!node || !ready) return
    const size = () => ({
      width: Math.max(40, node.clientWidth),
      height: Math.max(80, node.clientHeight),
    })
    const axis = {
      stroke: '#b9c9dc',
      font: '12px sans-serif',
      ticks: { show: false },
      grid: { stroke: '#22364b', width: 1 },
    }
    const compared = lines.some((l) => l.emphasis === 'main')
    const inner = (u: uPlot) => u.bbox.height / devicePixelRatio
    const extent = (u: uPlot) =>
      valueRange(known.low, known.high, inner(u) || 240, near, integer)
    const annotate: uPlot.Plugin = {
      hooks: {
        drawClear: [
          (u) => {
            if (early == null) return
            const { ctx, bbox } = u
            const right = u.valToPos(early, 'x', true)
            const w = right - bbox.left
            if (w < 2) return
            ctx.save()
            ctx.fillStyle = '#16283c'
            ctx.fillRect(bbox.left, bbox.top, w, bbox.height)
            ctx.restore()
          },
        ],
        draw: [
          (u) => {
            const { ctx, bbox } = u,
              ratio = devicePixelRatio
            ctx.save()
            if (early != null && gap) {
              const right = u.valToPos(early, 'x', true)
              const w = right - bbox.left
              ctx.font = 12 * ratio + 'px sans-serif'
              ctx.fillStyle = '#c3d1e2'
              ctx.textAlign = 'center'
              ctx.textBaseline = 'middle'
              if (w > ctx.measureText(gap).width + 14 * ratio)
                ctx.fillText(gap, bbox.left + w / 2, bbox.top + bbox.height / 2)
            }
            if (cut) {
              // A break in the axis, the usual sign that it skips zero.
              const x = bbox.left,
                y = bbox.top + bbox.height - 5 * ratio
              ctx.lineWidth = 2 * ratio
              ctx.strokeStyle = '#ffc572'
              ctx.beginPath()
              for (const [i, dx] of [-7, 7, -7, 7].entries())
                ctx.lineTo(x + dx * ratio, y - i * 5 * ratio)
              ctx.stroke()
            }
            ctx.restore()
          },
        ],
      },
    }
    const u = new uPlot(
      {
        ...size(),
        plugins: [...plugins, annotate],
        // Half of the last date hangs over the right edge of the plot.
        padding: [10, 46, 0, 0],
        legend: { show: false },
        cursor: { drag: { x: false, y: false }, points: { size: 7 } },
        scales: {
          x: { time: false },
          y: log
            ? {
                distr: 100,
                fwd: Math.log1p,
                bwd: Math.expm1,
                range: (_, _min, max) => [
                  0,
                  Math.expm1(Math.log1p(Math.max(1, max)) * 1.04),
                ],
              }
            : {
                range: (u) => {
                  const r = extent(u)
                  return [r.min, r.max]
                },
              },
        },
        axes: [
          {
            ...axis,
            size: 34,
            splits: (u, _i, min, max) =>
              dayTicks(min, max, u.bbox.width / devicePixelRatio),
            values: (_, xs) => dayLabels(xs),
          },
          {
            ...axis,
            size: 82,
            splits: (u, _i, _min, max) =>
              log ? logTicks(max, inner(u)) : extent(u).ticks,
            filter: (_, splits) => splits,
            values: (_, ys) =>
              log
                ? ys.map((y) => axisNumbers([y], suffix)[0])
                : axisNumbers(ys, suffix),
          },
        ],
        series: [
          {},
          ...lines.map((line) => {
            const starts = line.values.filter(
              (v, i) =>
                v != null &&
                line.values[i - 1] == null &&
                line.values[i + 1] == null,
            ).length
            return {
              label: line.name,
              stroke: line.color + (line.emphasis === 'other' ? 'a8' : ''),
              width: line.emphasis === 'main' ? 4 : compared ? 1.5 : 2.5,
              points: { show: known.count < 5 || starts > 0, size: 6 },
              spanGaps: false,
            }
          }),
        ],
        hooks: {
          setCursor: [
            (p) => {
              const i = p.cursor.idx ?? undefined
              setCursor(i)
              live.current.onHover?.(i)
            },
          ],
        },
      },
      [
        days,
        ...lines.map((l) => l.values.map((v) => v ?? null)),
      ] as uPlot.AlignedData,
      node,
    )
    const observer = new ResizeObserver(() => u.setSize(size()))
    observer.observe(node)
    return () => {
      observer.disconnect()
      u.destroy()
    }
  }, [
    plugins,
    days,
    lines,
    ready,
    known,
    near,
    cut,
    log,
    integer,
    suffix,
    early,
    gap,
  ])

  return (
    <section className={'lineChart ' + className}>
      <div className="lcHead">
        <h3>
          {subject && <em>{subject}</em>}
          {title}
          {unit && <small>単位: {unit}</small>}
        </h3>
        {!!days.length && (
          <time className={cursor == null ? undefined : 'lcPointed'}>
            {cursor == null ? '基準日 ' : '指した日 '}
            {date(days[at])}
          </time>
        )}
      </div>
      {legend === undefined ? (
        <div className="lcLegend">
          {lines.map((line) => {
            const value = line.values[at]
            const change = changeOver(days, line.values)
            return (
              <div key={line.key}>
                <span>
                  <i style={{ background: line.color }} />
                  {line.label}
                </span>
                <b className="lcValue">{value == null ? '―' : format(value)}</b>
                {change && (
                  <small title={date(change.from) + 'からの変化'}>
                    期間中{' '}
                    {change.rate != null && !points ? (
                      <>
                        <b>
                          {signed(
                            (100 * Math.abs(change.rate)).toFixed(1) + '%',
                            change.rate,
                          )}
                        </b>
                        （{signed(format(Math.abs(change.delta)), change.delta)}
                        ）
                      </>
                    ) : (
                      <b>
                        {points
                          ? signed(
                              Math.abs(change.delta).toFixed(2) + 'ポイント',
                              change.delta,
                            )
                          : signed(
                              format(Math.abs(change.delta)),
                              change.delta,
                            )}
                      </b>
                    )}
                  </small>
                )}
              </div>
            )
          })}
        </div>
      ) : (
        legend
      )}
      {(ready || tools) && (
        <div className="lcBar">
          {range && (
            <span className="lcRange">
              {range.short && <b>{range.short}</b>}
              記録 {range.text}
            </span>
          )}
          {early != null && gap && (
            <span className="lcRange">
              {date(early)}より前は空白: {gap}
            </span>
          )}
          {cut && (
            <span className="lcCut">
              縦軸は0から始まっていません。変化を拡大しています
            </span>
          )}
          {offer && (
            <span className="an-switch" role="group" aria-label="縦軸の範囲">
              {['0から', '変化を拡大'].map((label, i) => (
                <button
                  key={label}
                  aria-pressed={near === Boolean(i)}
                  onClick={() => setZoom(Boolean(i))}
                >
                  {label}
                </button>
              ))}
            </span>
          )}
          {tools}
        </div>
      )}
      {ready ? (
        <div
          className="an-chart"
          ref={box}
          role="img"
          aria-label={(subject ? subject + 'の' : '') + title}
        />
      ) : (
        <p className="lcWaiting">
          {waiting ?? '記録が2点そろうと推移を表示します。'}
        </p>
      )}
    </section>
  )
}
