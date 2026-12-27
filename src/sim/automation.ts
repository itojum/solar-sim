import { realPower } from '../powers'
import { maxEfficiency } from '../data/efficiency'

// Fraction of 2026 labour hours needed for the same task. Up to level V, tasks
// are automated one by one, each time a further part of the first number.
// Beyond it whole chains run by themselves, and every level cuts staff by the
// same ratio until only the second number is left at level X.
const floor: Record<string, [number, number]> = {
  採掘場: [0.15, 0.04],
  無人採掘場: [0.15, 0.04],
  浄水施設: [0.2, 0.05],
  冷却水再生装置: [0.2, 0.05],
  太陽光パネル群: [0.15, 0.04],
  地熱発電所: [0.15, 0.04],
  農場: [0.23, 0.06],
  燃料工場: [0.23, 0.06],
  造船所: [0.35, 0.12],
  貨物輸送: [0.3, 0.1],
  '旅客・観光': [0.4, 0.18],
  '金融・保険': [0.35, 0.12],
  情報通信: [0.32, 0.1],
  医療: [0.58, 0.3],
  '教育・職業訓練': [0.65, 0.4],
  介護: [0.8, 0.5],
  保育: [0.82, 0.6],
  '商業・生活支援': [0.55, 0.25],
  大学: [1, 1],
  研究所: [1, 1],
}
const factory: [number, number] = [0.28, 0.08]
const turning = 5
const penetration = [0, 0, 0.07, 0.18, 0.35, 0.57]
const staffing: Record<string, number[]> = Object.create(null)
for (const name of [...Object.keys(floor), '加工']) {
  const [tasks, last] = floor[name] ?? factory
  const base = 1 - (1 - tasks) * penetration[turning]
  staffing[name] = Array.from({ length: maxEfficiency + 1 }, (_, level) =>
    level <= turning
      ? 1 - (1 - tasks) * penetration[level]
      : base *
        realPower(last / base, (level - turning) / (maxEfficiency - turning)),
  )
}
export function staffingRatio(name: string, level: number) {
  return (staffing[name] ?? staffing.加工)[level]
}

// Automatic changeovers and night shifts raise the ceiling of a factory. It
// reaches a third more at level V and four times the opening rate at level X.
const nights = 1 + 0.8 * (1 - staffing.加工[turning])
export function throughputFactor(name: string, level: number) {
  return level <= turning
    ? 1 + 0.8 * (1 - staffingRatio(name, level))
    : nights *
        realPower(4 / nights, (level - turning) / (maxEfficiency - turning))
}

// Staffing between two generations.
export function betweenRatio(name: string, level: number) {
  const low = Math.floor(level),
    part = level - low
  const ratio = staffingRatio(name, low)
  return part ? ratio + part * (staffingRatio(name, low + 1) - ratio) : ratio
}

// Reuse the same productivity premium across bids without fractional powers
// for every facility and closing. The default row covers all processing plants.
const premium: Record<string, number[]> = Object.create(null)
for (const name in staffing)
  premium[name] = staffing[name].map((ratio) => realPower(ratio, -0.32))
export function productivityPremium(name: string, level: number) {
  return (premium[name] ?? premium.加工)[level]
}
