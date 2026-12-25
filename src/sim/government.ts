import type { Axis } from '../data/values'
import type { Doctrine } from './doctrine'
import type { Base, Values } from './types'

export type Conditions = { above?: Partial<Values>; below?: Partial<Values> }
// How a nation decides. The form of rule sets how long a course is held, how
// hard it is to leave, and which courses its rulers never or always consider.
export type Regime = Conditions & {
  // Shortest and longest term in years. A crown keeps its course for a reign,
  // and uses these only while the throne has no known holder.
  term: [number, number]
  reign?: boolean
  // Advantage of the present course when the term ends.
  continuity: number
  // How readily discontent brings the whole system down.
  fragility: number
  always?: Doctrine
  never?: Doctrine
}
export const regimes = {
  民主制: {
    below: { control: 60 },
    term: [3, 5],
    continuity: 1,
    fragility: 0.4,
  },
  寡頭制: {
    above: { trade: 55 },
    term: [5, 8],
    continuity: 2,
    fragility: 1,
    never: '福祉国家',
  },
  君主制: {
    above: { control: 35 },
    below: { science: 55 },
    term: [8, 20],
    reign: true,
    continuity: 2,
    fragility: 0.8,
  },
  一党制: {
    above: { control: 50 },
    term: [5, 5],
    continuity: 4,
    fragility: 0.7,
    never: '小さな政府',
  },
  軍事政権: {
    above: { control: 45, military: 60 },
    term: [1, 8],
    continuity: 2,
    fragility: 1.5,
    always: '軍備増強',
    never: '軍縮',
  },
} satisfies Record<string, Regime>
export type RegimeName = keyof typeof regimes
export type Government = { name: RegimeName; since: number }

// Political support for an option: the further the values lie beyond its
// lines, on either side, the stronger. Undefined if any line is not met.
export function support(values: Values, { above, below }: Conditions) {
  let least = Infinity
  for (const k in above)
    least = Math.min(least, values[k as Axis] - above[k as Axis]!)
  for (const k in below)
    least = Math.min(least, below[k as Axis]! - values[k as Axis])
  if (least < 0) return
  return 12 + (least === Infinity ? 0 : least)
}
// Draw one option, weighted by support. The ticket lies between 0 and 1.
export function draw<T extends string>(
  open: { name: T; support: number }[],
  ticket: number,
) {
  let left = ticket * open.reduce((sum, x) => sum + x.support, 0)
  let name = open[0].name
  for (const x of open) {
    name = x.name
    if ((left -= x.support) < 0) break
  }
  return name
}
export function openRegimes(values: Values) {
  const open: { name: RegimeName; support: number }[] = []
  for (const name of Object.keys(regimes) as RegimeName[]) {
    const s = support(values, regimes[name])
    if (s !== undefined) open.push({ name, support: s })
  }
  return open
}

// Monthly chance that the system falls. Ordinary discontent does nothing;
// a new system is given five years to prove itself.
export function collapseRisk(g: Government, homes: Base[], day: number) {
  if (day - g.since < 1826) return 0
  let people = 0,
    anger = 0
  for (const b of homes)
    if (!b.unmanned && b.population > 0) {
      people += b.population
      anger += b.population * b.unrest
    }
  if (!people) return 0
  return (Math.max(0, anger / people - 40) / 1000) * regimes[g.name].fragility
}
