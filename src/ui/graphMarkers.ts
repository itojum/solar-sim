import { createContext, useContext } from 'react'
import type uPlot from 'uplot'
import type { HistoryEvent, World } from '../sim/types'
import { YEAR } from '../sim/core'
import {
  eventText,
  intervention,
  topics,
  turningPoint,
  type Topic,
} from '../worker/history'
import { date } from './common'

export const noMarkers: uPlot.Plugin[] = []
export const Markers = createContext(noMarkers)
export const useMarkers = () => useContext(Markers)

type Point = { e: HistoryEvent; topic: Topic }

export function graphEvents(w: World, years: number, subject?: string) {
  const start = years ? w.day - years * YEAR : -Infinity
  const local = subject ? w.bases[subject] : undefined
  const points: Point[] = []
  for (let i = w.chronicle.length - 1; i >= 0; i--) {
    const e = w.chronicle[i]
    if (e.day < start) break
    const topic = intervention(e) ? 'intervention' : turningPoint(e)
    if (!topic) continue
    if (
      subject &&
      topic !== 'intervention' &&
      e.bodyId !== subject &&
      !e.actors.includes(subject) &&
      !(
        local &&
        (local.bodyId === e.bodyId || e.actors.includes(local.ownerId))
      )
    )
      continue
    points.push({ e, topic })
  }
  return points.reverse()
}

const priority: Record<Topic, number> = {
  intervention: 5,
  conflict: 4,
  sovereignty: 4,
  settlement: 3,
  economic: 2,
  treaty: 1,
}
// Group nearby dates at the displayed scale, retaining every original entry.
// Keep the guide at the representative event's precise date, not the bin centre.
export function clusters(
  points: Point[],
  start: number,
  end: number,
  width: number,
) {
  if (width <= 0 || end <= start) return []
  const bins = Math.max(1, Math.floor(width / 30))
  const result = new Map<
    number,
    { centre: number; x: number; topic: Topic; entries: HistoryEvent[] }
  >()
  for (const { e, topic } of points) {
    if (e.day < start || e.day > end) continue
    const pos = (e.day - start) / (end - start)
    const k = Math.min(bins - 1, Math.floor(pos * bins)),
      x = width * pos
    const existing = result.get(k)
    if (!existing) {
      result.set(k, {
        centre: (width * (k + 0.5)) / bins,
        x,
        topic,
        entries: [e],
      })
    } else {
      existing.entries.push(e)
      if (priority[topic] > priority[existing.topic]) {
        existing.topic = topic
        existing.x = x
      }
    }
  }
  return [...result.values()]
}

export function markers(
  points: Point[],
  select: (entries: HistoryEvent[]) => void,
): uPlot.Plugin {
  const last = new WeakMap<uPlot, string>()
  function draw(p: uPlot) {
    const { min, max } = p.scales.x
    if (min == null || max == null) return
    const width = p.valToPos(max, 'x')
    const key = [min, max, width].join(':')
    if (last.get(p) === key) return
    last.set(p, key)
    const layer = document.createElement('div')
    layer.className = 'historyMarkers'
    for (const { centre, x, topic, entries } of clusters(
      points,
      min,
      max,
      width,
    )) {
      const [name, color] = topics[topic]
      const button = document.createElement('button'),
        guide = document.createElement('i')
      button.type = 'button'
      button.style.color = guide.style.color = color
      guide.style.left = x + 'px'
      button.style.left = centre + 'px'
      if (topic === 'intervention') {
        guide.className = 'manual'
        // Dense groups still retain separate dashed guides at every distinct intervention date.
        const positions = new Set([Math.round(x)])
        for (const e of entries) {
          if (!intervention(e)) continue
          const pos = (width * (e.day - min)) / (max - min)
          if (positions.has(Math.round(pos))) continue
          positions.add(Math.round(pos))
          const extra = guide.cloneNode() as HTMLElement
          extra.style.left = pos + 'px'
          layer.append(extra)
        }
      }
      button.textContent =
        entries.length === 1
          ? '◆'
          : entries.length > 99
            ? '99+'
            : String(entries.length)
      const label =
        date(entries[0].day) +
        (entries[0].day !== entries[entries.length - 1].day
          ? '〜' + date(entries[entries.length - 1].day)
          : '') +
        ' ' +
        (entries.length === 1
          ? name + ' ' + eventText(entries[0].text)
          : name + 'など ' + entries.length + '件')
      button.title = label
      button.setAttribute('aria-label', label + 'の記録を開く')
      button.onmousedown = (e) => e.stopPropagation()
      button.onclick = () => select(entries.slice().reverse())
      layer.append(guide, button)
    }
    p.over.querySelector('.historyMarkers')?.remove()
    p.over.append(layer)
  }
  return { hooks: { draw } }
}
