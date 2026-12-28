import { orbitResidents } from '../sim/bodyStats'
import { eventText, intervention } from '../worker/history'
import { compactAmount, creditAmount } from './credits'
import { childrenOf } from '../data/moons'
import {
  Orbit,
  Factory,
  Rocket,
  Flag,
  FlaskConical,
  Swords,
  ShieldAlert,
  Castle,
  Handshake,
  Milestone,
  UserRound,
  Sparkles,
  MessagesSquare,
  TriangleAlert,
  Droplet,
  Boxes,
  Zap,
  Wheat,
  Fuel,
  Hexagon,
  Diamond,
  Triangle,
  Sun,
  Layers,
  Crown,
  Feather,
  Compass,
  ChevronRight,
} from 'lucide-react'
import type { HistoryEvent, World, Faction } from '../sim/types'
import { bodyNames } from '../sim/core'
export const date = (day: number) =>
  new Date(946728000000 + day * 86400000)
    .toISOString()
    .slice(0, 10)
    .replaceAll('-', '.')
// Contract unit rates retain two decimal places after conversion.
const unitPrice = new Intl.NumberFormat('ja-JP', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})
export function unitCredits(value: number, rate: number) {
  const n = value * rate
  if (Math.abs(n) < 0.005) return '0'
  return Math.abs(n) >= 1000 ? creditAmount(n) : unitPrice.format(n)
}
export const amount = compactAmount
export const names = bodyNames
export const planets = [
  'sun',
  'mercury',
  'venus',
  'earth',
  'moon',
  'mars',
  'eros',
  'vesta',
  'psyche',
  'jupiter',
  'saturn',
  'uranus',
  'neptune',
  'pluto',
].flatMap((id) => [id, ...childrenOf(id)])
export const goods = {
  water: Droplet,
  metal: Boxes,
  energy: Zap,
  food: Wheat,
  fuel: Fuel,
}
export const colors = {
  water: '#4eb9ff',
  metal: '#abbcda',
  energy: '#ffca53',
  food: '#5dda9a',
  fuel: '#bd95ff',
}
export const events = {
  migration: ['移住', UserRound, '#76e5ce'],
  travel: ['旅行', Compass, '#b09afe'],
  start: ['歴史', Orbit, '#58ccff'],
  development: ['発展', Factory, '#57dac1'],
  launch: ['出航', Rocket, '#75bdff'],
  colony: ['開拓', Flag, '#53e4bb'],
  tech: ['技術', FlaskConical, '#b69aff'],
  war: ['開戦', Swords, '#ff816a'],
  blockade: ['封鎖', ShieldAlert, '#f99c65'],
  capture: ['占領', Castle, '#ff9188'],
  peace: ['講和', Handshake, '#68efbf'],
  independence: ['独立', Milestone, '#ffc675'],
  person: ['人物', UserRound, '#a7aaff'],
  intervention: ['介入', Sparkles, '#59e2ff'],
  diplomacy: ['外交', MessagesSquare, '#79aedf'],
  crisis: ['危機', TriangleAlert, '#ffa260'],
} as const
export function EventLine({
  label,
  e,
  jump,
}: {
  label?: string
  e: HistoryEvent
  jump: (e: HistoryEvent) => void
}) {
  const [tag, Icon, c] = events[intervention(e) ? 'intervention' : e.kind]
  return (
    <button
      className="event"
      onClick={() => jump(e)}
      title={label ?? eventText(e.text)}
      data-grouped={label ? true : undefined}
    >
      <time>{date(e.day)}</time>
      <span style={{ color: c }}>
        <Icon size={16} />
        {tag}
      </span>
      <div>{label ?? eventText(e.text)}</div>
      <ChevronRight size={15} className="eventGo" aria-hidden="true" />
    </button>
  )
}
export function FlagName({ f }: { f: Faction }) {
  const Icon = [
    Hexagon,
    Diamond,
    Triangle,
    Sun,
    Layers,
    Crown,
    Feather,
    Compass,
  ][Number(f.id.slice(1)) % 8]
  return (
    <span className="flag">
      <Icon size={17} fill={f.color + '38'} color={f.color} />
      {f.name}
    </span>
  )
}
export const total = (w: World) =>
  Object.values(w.bases).reduce((a, b) => a + b.population, orbitResidents(w))
