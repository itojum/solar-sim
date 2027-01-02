import type { Base, Business } from './types'
// Share of posts requiring an engineer or equivalent professional credential.
// Universities and labs draw separately from the scientists pool in labs.ts.
const professional: Record<string, number> = {
  オフィス: 0.2,
  大学: 1,
  研究所: 1,
  医療: 0.34,
  '教育・職業訓練': 0.23,
  情報通信: 0.2,
  '金融・保険': 0.13,
  造船所: 0.16,
  推進器工場: 0.24,
  船体部材工場: 0.24,
  航法装置工場: 0.24,
  兵器工場: 0.12,
  弾薬工場: 0.12,
  核燃料工場: 0.23,
  半導体工場: 0.14,
  電子部品工場: 0.14,
  医薬品工場: 0.21,
  樹脂工場: 0.09,
  化学薬品工場: 0.09,
  肥料工場: 0.09,
  生命維持装置工場: 0.18,
  蓄電池工場: 0.1,
  太陽電池工場: 0.1,
  精密機械工場: 0.08,
  ロボット工場: 0.08,
}
export const specialistShare = (name: string, b?: Base) => {
  if (
    b &&
    !b.openingContracts &&
    (name === '商業・生活支援' || name === '情報通信')
  ) {
    const automation = b.equipment?.[name]?.levels.automation ?? 1
    const scale =
      (b.businesses?.[name]?.workers ?? 0) / Math.max(1, b.labor?.force ?? 0)
    return (
      (professional[name] ?? 0) +
      Math.min(
        0.15,
        0.015 * Math.max(0, automation - 2) + 0.15 * Math.max(0, scale - 0.1),
      )
    )
  }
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
// Use the last settled payroll, before writing this month's contracts.
export function dispute(x: Business, staff: number) {
  const debt = x.arrears ?? 0
  // A settled account still has to clear any trace of last month's
  // dispute. A carried fraction cannot by itself make a worker quit.
  const remainder = x.quitRemainder ?? 0
  if (!debt && remainder >= 0 && remainder < 1) {
    x.quits = 0
    x.quitRemainder = 0
    x.strike = 0
    return 0
  }
  const age = x.delinquent ?? 0
  const exposure = debt ? Math.min(1, debt / (x.payroll || debt)) : 0
  const pressure = exposure * Math.min(1, age / 3)
  const leaving = staff * pressure * 0.06 + remainder
  x.quits = Math.floor(leaving)
  x.quitRemainder = staff && debt ? leaving - x.quits : 0
  x.strike = age >= 2 && staff > x.quits ? 0.4 * pressure : 0
  return x.quits
}

export function dismiss(b: Base, x: Business) {
  const count = x.workers ?? 0
  x.dismissed = (x.dismissed ?? 0) + count
  x.workers = x.openings = x.specialists = x.jobs = 0
  x.laborPlan = undefined
  x.exitRemainder = x.strike = x.quitRemainder = 0
  if (b.labor && count) {
    b.labor.employed = Math.max(0, b.labor.employed - count)
    b.labor.unemployed = b.labor.force - b.labor.employed
    b.labor.unemployment = b.labor.force
      ? b.labor.unemployed / b.labor.force
      : 0
  }
  return count
}
