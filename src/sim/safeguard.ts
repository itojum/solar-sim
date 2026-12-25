import { record } from './core'
import { products } from './products'
import type { Faction, World } from './types'

// Store the evidence at activation. Subsequent reviews replace the raw
// 12-period window, but must not change a measure already in force.
export type Safeguard = {
  rate: number
  started: number
  until: number
  reapplyAfter: number
  baseline: number
  recent: number
  outputBefore: number
  outputNow: number
  expired?: boolean
}

// Review dates are set from persistent identities. No global random draw
// is spent advancing the policy calendar, even after a save/reload.
export function reviewDelay(w: World, f: Faction) {
  const id = Number(f.id.slice(1)) || 0
  return 1 + (((w.seed >>> 0) + id * 11) % 29)
}
const essential = (i: number) => i === 0 || i === 3 || i === 5 || i === 28

// Read-only, including between quarterly reviews and when inspecting a save.
export function safeguard(
  w: World,
  f: Faction,
  item: number,
): Safeguard | undefined {
  const s = f.safeguards?.[item]
  if (
    s &&
    !s.expired &&
    s.started <= w.day &&
    w.day < s.until &&
    !f.mergedInto &&
    !essential(item)
  )
    return s
}

function assess(f: Faction, item: number, day: number): Safeguard | undefined {
  const d = f.duties!,
    rows = f.tradeWindow!
  const capacity = d.capacity[item]
  if (!(capacity > 0 && d.demand[item] > 0)) return
  let recent = 0,
    outputNow = 0,
    useNow = 0
  for (let j = 9; j < 12; j++) {
    recent += rows[j].incoming[item]
    outputNow += rows[j].made[item]
    useNow += rows[j].used[item]
  }
  if (!(recent > 0)) return
  recent /= 3
  outputNow /= 3
  useNow /= 3
  let baseline = 0,
    outputBefore = 0,
    useBefore = 0
  for (let j = 0; j < 9; j++) {
    baseline += rows[j].incoming[item]
    outputBefore += rows[j].made[item]
    useBefore += rows[j].used[item]
  }
  baseline /= 9
  outputBefore /= 9
  useBefore /= 9

  // A material rise in delivered units, including imports of a previously
  // domestic product. A price spike alone cannot pass either quantity test.
  const demand = Math.max(d.demand[item], useNow)
  const surge = recent - baseline
  if (!(recent >= 1.5 * baseline && surge >= 0.1 * demand)) return

  // Discount any output decline explained by shrinking domestic consumption.
  const expected =
    useBefore > 0
      ? outputBefore * Math.min(1, useNow / useBefore)
      : outputBefore
  const injury = expected - outputNow
  if (!(injury >= 0.1 * expected && injury >= 0.05 * demand)) return

  // First cover current production and unmet consumption. A port unable to
  // replace at least a quarter of the surge should not tax that supply.
  const spare = capacity - Math.max(outputNow, demand - recent)
  if (!(spare >= 0.25 * surge)) return
  const displaced = Math.min(surge, injury, spare)
  const points = Math.min(
    12,
    Math.max(1, Math.round((30 * displaced) / demand)),
  )
  const phase =
    (Number(f.id.slice(1)) || 0) * 37 + item * 13 + Math.floor(day / 90) * 7
  const duration = 135 + (phase % 61) + points * 3
  const cooldown = 150 + ((phase * 17) % 73)
  return {
    rate: points / 100,
    started: day,
    until: day + duration,
    reapplyAfter: day + duration + cooldown,
    baseline,
    recent,
    outputBefore,
    outputNow,
  }
}

export function expireSafeguards(w: World, f: Faction) {
  if (f.mergedInto) return
  const body = w.bases[f.capitalId]?.bodyId
  // The stored expiry flag prevents duplicate announcements on save reload.
  for (const key in f.safeguards) {
    const item = Number(key)
    const s = f.safeguards[item]
    if (w.day < s.until) continue
    if (!s.expired) {
      s.expired = true
      record(
        w,
        'diplomacy',
        f.name + 'で' + products[item].name + 'の緊急関税が期間満了',
        [f.id],
        body,
      )
    }
    if (w.day >= s.reapplyAfter) delete f.safeguards[item]
  }
}
export function reviewSafeguards(w: World, f: Faction) {
  if (f.mergedInto) return
  expireSafeguards(w, f)
  const rows = f.tradeWindow
  const body = w.bases[f.capitalId]?.bodyId
  const closing = f.duties?.day
  // The national hearing follows the quarter close, before the next
  // monthly trade history rolls in. All evidence uses the same cut-off.
  if (
    rows?.length !== 12 ||
    closing == null ||
    w.day < closing ||
    w.day - closing >= 30
  )
    return
  // A gap in old or newly independent countries' data is not zero imports.
  for (let j = 0; j < 12; j++)
    if (rows[j].day !== closing - 30 * (11 - j)) return

  for (let item = 0; item < products.length; item++) {
    if (essential(item) || f.safeguards?.[item]) continue
    const s = assess(f, item, w.day)
    if (!s) continue
    ;(f.safeguards ??= {})[item] = s
    record(
      w,
      'diplomacy',
      f.name +
        'が' +
        products[item].name +
        'の輸入急増と国内減産を受け、緊急関税を発動（' +
        (s.until - s.started) +
        '日間、＋' +
        Math.round(s.rate * 100) +
        'ポイント）',
      [f.id],
      body,
    )
  }
}
