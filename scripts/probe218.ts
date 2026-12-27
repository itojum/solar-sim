import { createWorld as initial, step as advance, type World } from '../src/sim'
import { foodCover } from '../src/sim/spoilage'
export { bodyNames } from '../src/sim'

export type Memory = {
  scarcity: number
  isolation: number
  newcomers: number
  shift: number
}
export function evolve(
  m: Memory,
  shortage: number,
  blocked: boolean,
  incoming: number,
  legacy = false,
) {
  // One generation is 25 360-day years. Arrivals replace the same share
  // of residents' local experience without assigning a national trait.
  const mix = Math.max(0, Math.min(1, incoming))
  const keep = 1 - mix
  m.newcomers = m.newcomers * (1 - 1 / 300) * keep + mix
  m.scarcity =
    m.scarcity * keep * (1 - 1 / 300) +
    (blocked && !legacy ? 0 : Math.min(1, shortage / 30)) / 300
  m.isolation = m.isolation * keep * (1 - 1 / 300) + Number(blocked) / 300
  // Arrivals dilute past experience, but do not vote against autonomy.
  const exposure = Math.min(1, m.scarcity + m.isolation)
  m.shift = legacy ? 8 * (exposure - m.newcomers) : 4 * exposure
}

function counters() {
  return {
    negotiations: 0,
    entries: {} as Record<string, number>,
    recentReturns: 0,
    negotiationPeriods: 0,
    previous: {} as Record<string, boolean>,
    moves: 0,
    moveDelta: 0,
    quiet: 0,
    quietDelta: 0,
    peak: 0,
    period: 0,
    snapshots: [] as number[][],
    prior: {} as Record<string, number>,
  }
}
let log = counters()
type Model = World & {
  experience?: {
    legacy?: boolean
    active: boolean
    rows: Record<string, Memory>
  }
}
export function createWorld(seed: number, mode: string) {
  log = counters()
  const w: Model = initial(seed)
  if (mode !== 'base')
    w.experience = {
      active: mode !== 'observe',
      legacy: mode === 'choice',
      rows: {},
    }
  return w
}
export function step(w: Model) {
  advance(w)
  if (w.accountsDay !== w.day) return
  const start = performance.now()
  log.period++
  const sample = log.period % 120 === 0
  const shifts: number[] = []
  let drift = 0,
    paired = 0
  const rows = w.experience?.rows
  for (const b of Object.values(w.bases)) {
    if (!b.population || b.unmanned || b.status === 'abandoned') {
      if (rows) delete rows[b.id]
      delete log.previous[b.id]
      delete log.prior[b.id]
      continue
    }
    const now = b.movementStage === '自治交渉の機運'
    if (now) {
      log.negotiationPeriods++
      if (!log.previous[b.id]) {
        log.negotiations++
        if (log.period - (log.entries[b.id] ?? -Infinity) <= 12)
          log.recentReturns++
        log.entries[b.id] = log.period
      }
    }
    log.previous[b.id] = now
    if (!rows) continue
    const m = (rows[b.id] ??= {
      scarcity: 0,
      isolation: 0,
      newcomers: 0,
      shift: 0,
    })
    const old = m.shift
    const arrivals = b.demography?.recent.at(-1)?.[4] ?? 0
    evolve(
      m,
      Number(w.experience?.legacy ? b.stock.food <= 0 : foodCover(b) <= 0) *
        30 +
        Number(b.stock.metal <= 0) * 10 +
        Number(b.stock.fuel <= 0) * 10,
      !!b.blockade,
      arrivals / b.population,
      w.experience?.legacy,
    )
    if (arrivals) {
      log.moves++
      log.moveDelta += m.shift - old
    } else {
      log.quiet++
      log.quietDelta += m.shift - old
    }
    if (sample) {
      shifts.push(m.shift)
      if (b.id in log.prior) {
        drift += Math.abs(m.shift - log.prior[b.id])
        paired++
      }
      log.prior[b.id] = m.shift
    }
  }
  if (sample && shifts.length) {
    const mean = shifts.reduce((a, b) => a + b, 0) / shifts.length
    log.snapshots.push(
      [
        log.period,
        shifts.length,
        Math.min(...shifts),
        mean,
        Math.max(...shifts),
        Math.sqrt(
          shifts.reduce((a, b) => a + (b - mean) ** 2, 0) / shifts.length,
        ),
        paired ? drift / paired : 0,
        shifts.filter((x) => Math.abs(x) >= (w.experience?.legacy ? 7.9 : 3.95))
          .length,
      ].map((x) => +x.toFixed(5)),
    )
  }
  log.peak = Math.max(log.peak, performance.now() - start)
}
export function report(w: Model) {
  const { negotiations, moves, moveDelta, quiet, quietDelta, peak, snapshots } =
    log
  return {
    negotiations,
    distinct: Object.keys(log.entries).length,
    recentReturns: log.recentReturns,
    negotiationPeriods: log.negotiationPeriods,
    independent: Object.values(w.factions).filter((f) => f.parentId).length,
    moves,
    moveDelta: moveDelta / (moves || 1),
    quietDelta: quietDelta / (quiet || 1),
    peak,
    snapshots,
  }
}
