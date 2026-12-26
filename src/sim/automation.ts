// Fraction of 2026 labour hours needed for the same task once fully automated.
// Early upgrades cover individual tasks, not the whole production chain.
const floor: Record<string, number> = {
  採掘場: 0.15,
  無人採掘場: 0.15,
  浄水施設: 0.2,
  冷却水再生装置: 0.2,
  太陽光パネル群: 0.15,
  地熱発電所: 0.15,
  農場: 0.23,
  燃料工場: 0.23,
  造船所: 0.35,
  貨物輸送: 0.3,
  '旅客・観光': 0.4,
  '金融・保険': 0.35,
  情報通信: 0.32,
  医療: 0.58,
  '教育・職業訓練': 0.65,
  介護: 0.8,
  保育: 0.82,
  '商業・生活支援': 0.55,
  大学: 1,
  研究所: 1,
}
const penetration = [0, 0, 0.1, 0.28, 0.57, 1]
export function staffingRatio(name: string, level: number) {
  return 1 - (1 - (floor[name] ?? 0.28)) * penetration[level]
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
for (const name of [...Object.keys(floor), '加工']) {
  premium[name] = penetration.map((_, i) => staffingRatio(name, i) ** -0.32)
}
export function productivityPremium(name: string, level: number) {
  return (premium[name] ?? premium.加工)[level]
}
