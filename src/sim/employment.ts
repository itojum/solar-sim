import type { Base, Business } from './types'
// Share of posts requiring an engineer or equivalent professional credential.
// Universities and labs draw separately from the scientists pool in labs.ts.
const professional: Record<string, number> = {
  大学: 1,
  研究所: 1,
  医療: 0.34,
  '教育・職業訓練': 0.23,
  情報通信: 0.2,
  '金融・保険': 0.13,
  造船所: 0.16,
  宇宙機工場: 0.24,
  軍需工場: 0.12,
  核燃料工場: 0.23,
  電子部品工場: 0.14,
  医薬品工場: 0.21,
  化学工場: 0.09,
  生命維持設備工場: 0.18,
  電力機器工場: 0.1,
  機械工場: 0.08,
  軌道エレベーター: 0.18,
}
export const specialistShare = (name: string, b?: Base) => {
  if (b && name === '医療')
    return (
      professional[name] +
      0.025 * ((b.equipment?.医療?.levels.medicine ?? 1) - 1)
    )
  return professional[name] ?? 0
}
export function employmentProtected(b: Base) {
  return (
    !b.unmanned &&
    b.status !== 'abandoned' &&
    (b.kind === 'city' ||
      (b.kind === 'colony' &&
        b.status === 'stable' &&
        b.population >= 100000 &&
        (b.academy?.education ?? 0) >= 0.6))
  )
}
export function dismiss(b: Base, x: Business) {
  const count = x.workers ?? 0
  x.dismissed = (x.dismissed ?? 0) + count
  x.workers = x.openings = x.specialists = x.jobs = 0
  x.exitRemainder = 0
  if (b.labor && count) {
    b.labor.employed = Math.max(0, b.labor.employed - count)
    b.labor.unemployed = b.labor.force - b.labor.employed
    b.labor.unemployment = b.labor.force
      ? b.labor.unemployed / b.labor.force
      : 0
  }
  return count
}
