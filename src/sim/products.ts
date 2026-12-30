import { engine, type Region } from '../wasm/engine'
import { modeCapacity, powerRatio, adjustPower } from './operatorMode'
import { clearRow, numericRow } from './numericRows'
import { operatingSites, type Workplace } from './workplaces'
import type { District } from './regionalProduction'
import { minimumStock } from './regionalProduction'
import {
  efficiencyGrade,
  efficiencyLabel,
  matchingEfficiency,
  maxEfficiency,
} from '../data/efficiency'
import { factoryDelay } from './industrialPolicy'
import { fullOverhead, lastComponent } from './processing'
import { cargoMonths, exportStore } from './exports'
import { changeRate, processReturn } from './processReturn'
import { chooseSubstrate, resinRisk, substrateGrade } from './secondaryInputs'
import { glassSubstrate } from './substrate'
import { diggingAt } from './ore'
import { governmentBids } from './procurement'
import { material } from './materialId'
import { homeRepairs } from './building'
import { materialOrders, repairUnits } from './facilities'
import { compileMethod, learnCluster, replacementDesk } from './process'
import { prepareMonthlyBatch, monthlyWords } from './monthlyBatch'
import { applyGrades } from './lotGrade'
import { applyLearning } from './clusterLearning'
import { produceGrade } from './quality'
import { methodTech, methodAutomation } from './methods'
import { farmInquiry, nutrientCoverage, nutrientRate } from './nutrients'
import { recoverOxygen, breathe } from './localSupply'
import { basket, priority, attainable } from './households'
import { basicDemand, forecastUse, localQuote } from './planning'
import { basicRate } from './basicCatalog'
import { laborEfficiency } from './staffingFactor'
import {
  facilityName,
  factoryFor,
  factoryLayout,
  factorySites,
  firstFactory,
  firstPlant,
  hasLand,
} from './factories'
import { createAllocation } from './allocation'
import { dockHeld, dockTarget, spoilDock } from './dockParts'
import { pantryDays, shelfLife, storageDecay } from './spoilage'
import { rations } from './materialId'
import {
  prepareLineCost,
  quoteProductionCost,
  initializeCosts,
  mixProduction,
  updateProductionCost,
} from './costing'
import type { Plant } from './accounts'
import { resources, clamp } from './core'
import type { Base, Business, Faction, World } from './types'
import type { Equipment } from './methods'
import { localTech } from './localTech'
import {
  hullParts,
  installed,
  operatingUnits,
  shipParts,
  shipyardLevel,
} from './industry'
import { environments } from '../data/environments'
import { moons } from '../data/moons'

type Product = {
  name: string
  group: string
  price: number
  recipe: [number, number][]
  mass: number
  volume: number
  storage: string
  spoilage: number
  hazard: boolean
}
function good(
  name: string,
  group: string,
  price: number,
  mass: number,
  ...recipe: [number, number][]
): Product {
  // Cargo units use relative mass and stowage volume, not kilograms.
  const gas = group === '工業ガス',
    cold = ['加工食品', '食料', '医薬品'].includes(name)
  const liquid = ['水', '燃料', '炭化水素', '化学薬品'].includes(name)
  const nuclear = name === '核燃料' || name === 'ウラン'
  const hazard =
    nuclear ||
    ['酸素', '燃料', '炭化水素', '化学薬品', '弾薬', '蓄電池'].includes(name)
  const delicate =
    group === '電子産業' || group === '機械産業' || group === '宇宙産業'
  const storage = nuclear
    ? '遮蔽容器'
    : gas
      ? '加圧タンク'
      : cold
        ? '低温倉庫'
        : liquid
          ? '密閉タンク'
          : hazard
            ? '防火区画'
            : delicate
              ? '防振容器'
              : '一般倉庫'
  const volume =
    mass *
    (gas
      ? 2.4
      : cold
        ? 1.5
        : nuclear
          ? 1.9
          : delicate
            ? 1.6
            : group === '鉱物資源'
              ? 0.65
              : 1)
  const spoilage =
    name === '食料'
      ? 30 / 365
      : name === '加工食品'
        ? 0
        : name === '医薬品'
          ? 0.018
          : gas
            ? 0.007
            : liquid
              ? 0.002
              : delicate
                ? 0.001
                : 0
  return {
    name,
    group,
    price,
    recipe,
    mass,
    volume,
    storage,
    spoilage,
    hazard,
  }
}

export function retention(i: number, days: number) {
  // A load of food holds every age up to its shelf life.
  if (i === 3) return Math.max(0, 1 - Math.max(0, days) / shelfLife)
  return (1 - products[i].spoilage) ** (Math.max(0, days) / 30)
}

// Stable save indices. Recipes use quantities per finished unit in dependency
// order. The first five resources are produced by the existing daily economy.
export const products: Product[] = [
  good('水', '基礎資源', 1, 1),
  good('金属', '基礎資源', 2.1, 1.15),
  good('エネルギー', '基礎資源', 0.55, 0.28),
  good('食料', '基礎資源', 1.6, 0.7),
  good('燃料', '基礎資源', 2.2, 0.8),
  // 5–14. Extraction also draws power and fuel from local inventories.
  good('酸素', '工業ガス', 2.4, 0.85, [0, 1.1], [2, 0.75]),
  good('窒素', '工業ガス', 1.5, 0.85, [2, 0.65], [4, 0.05]),
  good('炭素', '鉱物資源', 1.8, 0.85, [2, 0.48], [4, 0.1]),
  good('ケイ素', '鉱物資源', 3.5, 1, [2, 1.9], [4, 0.12]),
  good('銅', '鉱物資源', 4.5, 1.25, [2, 1.8], [4, 0.21]),
  good('チタン', '鉱物資源', 8, 1.15, [2, 3.4], [4, 0.38]),
  good('希土類', '鉱物資源', 16, 0.85, [2, 5], [0, 0.65], [4, 0.65]),
  good('リン', '鉱物資源', 3, 0.75, [2, 0.9], [4, 0.15]),
  good('ウラン', '鉱物資源', 24, 1.5, [2, 8], [4, 0.58], [0, 1.5]),
  good('炭化水素', '化学原料', 2.5, 0.78, [2, 0.7], [4, 0.08]),
  // 15–24
  good('鋼材', '工業素材', 4.2, 1.1, [1, 1.05], [7, 0.05], [2, 0.95]),
  good('アルミ合金', '工業素材', 5.4, 0.8, [1, 0.88], [8, 0.08], [2, 2.1]),
  good('ガラス', '工業素材', 4.7, 0.75, [8, 0.76], [2, 0.62]),
  good('樹脂', '化学製品', 4.5, 0.64, [14, 0.9], [2, 0.7]),
  good(
    '化学薬品',
    '化学製品',
    5.2,
    0.58,
    [14, 0.5],
    [6, 0.19],
    [0, 0.22],
    [2, 0.54],
  ),
  good(
    '肥料',
    '化学製品',
    4,
    0.65,
    [6, 0.42],
    [12, 0.25],
    [19, 0.21],
    [2, 0.22],
  ),
  good(
    '半導体',
    '電子産業',
    21,
    0.15,
    [8, 0.22],
    [11, 0.11],
    [19, 0.35],
    [0, 1.5],
    [2, 3.6],
  ),
  good(
    '蓄電池',
    '電子産業',
    12,
    0.75,
    [9, 0.35],
    [11, 0.19],
    [19, 0.32],
    [2, 1.05],
  ),
  good(
    '太陽電池',
    '電子産業',
    14,
    0.68,
    [17, 0.42],
    [21, 0.29],
    [16, 0.22],
    [2, 0.65],
  ),
  good(
    '電子部品',
    '電子産業',
    17,
    0.28,
    [21, 0.36],
    [9, 0.29],
    [18, 0.18],
    [2, 0.45],
  ),
  // 25–33
  good(
    '精密機械',
    '機械産業',
    19,
    1.05,
    [15, 0.73],
    [24, 0.35],
    [9, 0.21],
    [2, 1.18],
  ),
  good(
    'ロボット',
    '機械産業',
    34,
    1.1,
    [25, 0.65],
    [24, 0.46],
    [22, 0.32],
    [2, 1.5],
  ),
  good(
    '生命維持装置',
    '機械産業',
    28,
    0.86,
    [25, 0.45],
    [24, 0.36],
    [18, 0.16],
    [5, 0.42],
    [2, 1],
  ),
  good('医薬品', '生活必需品', 18, 0.12, [19, 0.46], [0, 0.6], [2, 1.45]),
  good('繊維', '生活必需品', 5, 0.46, [18, 0.5], [0, 0.21], [2, 0.31]),
  good('衣料品', '生活必需品', 8, 0.41, [29, 1.06], [2, 0.31]),
  good('加工食品', '生活必需品', 3.8, 0.58, [3, 1.03], [0, 0.15], [2, 0.26]),
  good(
    '家庭用品',
    '生活必需品',
    9,
    0.52,
    [18, 0.35],
    [16, 0.27],
    [24, 0.12],
    [2, 0.41],
  ),
  good(
    '建材',
    '建設資材',
    6.7,
    1.2,
    [15, 0.57],
    [17, 0.28],
    [18, 0.13],
    [2, 0.5],
  ),
  // 34–39
  good(
    '推進器',
    '宇宙産業',
    42,
    1.15,
    [10, 0.62],
    [25, 0.67],
    [24, 0.33],
    [4, 0.42],
    [2, 1.68],
  ),
  good(
    '船体部材',
    '宇宙産業',
    13,
    1.5,
    [16, 0.82],
    [10, 0.36],
    [15, 0.34],
    [2, 1.29],
  ),
  good(
    '航法装置',
    '宇宙産業',
    32,
    0.45,
    [21, 0.44],
    [24, 0.42],
    [25, 0.19],
    [2, 0.83],
  ),
  good(
    '兵器',
    '防衛産業',
    30,
    1.25,
    [15, 0.71],
    [25, 0.57],
    [24, 0.34],
    [2, 1.6],
  ),
  good(
    '弾薬',
    '防衛産業',
    8,
    0.73,
    [15, 0.43],
    [19, 0.46],
    [7, 0.11],
    [2, 0.31],
  ),
  good('核燃料', '原子力産業', 65, 0.5, [13, 1.38], [19, 0.43], [2, 9]),
]

// Geological suitability represents exploitable local deposits rather than
// all trace elements. Other ports may still use the same material as an input
// after importing it. Indices are stable commodity IDs, as in the recipes.
const deposits: Record<string, readonly number[]> = {
  mercury: [7, 8, 9, 10, 11, 13],
  venus: [6, 7],
  moon: [8, 10, 11, 12],
  mars: [6, 7, 8, 9, 12],
  phobos: [7, 8, 9],
  deimos: [7, 8],
  io: [8, 9, 10],
  amalthea: [7, 8, 9],
  himalia: [7, 8, 10],
  europa: [7],
  ganymede: [7, 8, 9],
  callisto: [7, 8, 12],
  titan: [6, 7, 14],
  enceladus: [7, 12, 14],
  triton: [6, 7, 14],
  pluto: [6, 7, 14],
  charon: [7],
}
const iceDeposits = [7]
const noDeposits: number[] = []
// National boundaries include very different mineral rights and established
// industrial clusters. Each commodity still has several producers on Earth.
const regionalGaps = [
  [10, 11, 26, 37],
  [12, 13, 20, 39],
  [9, 14, 21, 28],
  [11, 13, 23, 39],
  [10, 12, 22, 25],
].map((items) => {
  const unavailable = new Uint8Array(products.length)
  for (const item of items) unavailable[item] = 1
  return unavailable
})

// These are minimum viable line sizes in the same units as installed().
// Large factories need skilled operators even with advanced automation.
const lineSize = new Float64Array(40)
const workforce = new Float64Array(40)
const lineReason: string[] = []
const crewReason: string[] = []
function minimum(i: number, lines: number, people: number) {
  lineSize[i] = lines
  workforce[i] = people
  lineReason[i] = '工業力' + lines + '以上が必要'
  crewReason[i] = '人口' + people.toLocaleString('ja-JP') + '人以上が必要'
}
minimum(10, 2, 0)
minimum(11, 8, 0)
minimum(13, 12, 0)
minimum(15, 1, 0)
minimum(16, 2, 0)
minimum(17, 0.5, 0)
minimum(18, 1, 500)
minimum(19, 3, 1500)
minimum(20, 1, 500)
minimum(21, 45, 20000)
minimum(22, 5, 2500)
minimum(23, 10, 5000)
minimum(24, 6, 3000)
minimum(25, 10, 5000)
minimum(26, 20, 8000)
minimum(27, 4, 2000)
minimum(28, 12, 6000)
minimum(29, 1, 500)
minimum(30, 0.5, 250)
minimum(31, 0.1, 80)
minimum(32, 3, 1500)
minimum(33, 0.02, 0)
minimum(34, 6, 0)
minimum(35, 2, 0)
minimum(36, 10, 0)
minimum(37, 15, 8000)
minimum(38, 5, 2000)
minimum(39, 50, 20000)

export function productionRestriction(
  b: Base,
  f: Faction,
  i: number,
): string | undefined {
  const reason = siteRestriction(b, f, i)
  if (reason) return reason
  const name = facilityName(b, i)!
  if (i < firstPlant && !basicRate(b, i)) {
    if (b.businesses?.[name]?.state === '閉鎖') return name + 'が閉鎖中'
    if (b.businesses?.[name]?.state === '休止') return name + 'が休止中'
    return name + 'の操業要員不足'
  }
  if (i < firstPlant) return
  if (!b.factories?.includes(name)) return name + 'が必要'
  return operatingRestriction(b, i, name)
}

// A staffed line can have a zero operating rate and still plan its inputs.
// Only manufacture needs the rate, the UI only needs the reason.
function operatingRestriction(
  b: Base,
  i: number,
  name: string,
  rates?: Float64Array,
  line?: ProductionLine,
  plot = line?.workplace ? line.workplace.plot : b.plots?.[name],
): string | undefined {
  const shop = line ? line.shop : b.businesses?.[name]
  if (shop?.state === '休止') return name + 'が休止中'
  const efficiency = laborEfficiency(b, name, line)
  if (!efficiency) return name + 'の操業要員不足'
  if (i >= firstFactory && (b.damage >= 0.65 || b.stock.energy <= 0))
    return '工場の修復・電力供給が必要'
  if (rates)
    rates[i] = !shop
      ? 1
      : shop.state === '閉鎖'
        ? 0
        : Math.min(1, Math.max(0, shop.rate)) *
          efficiency *
          modeCapacity(plot)
}

export function siteRestriction(
  b: Base,
  f: Faction,
  i: number,
  levels?: Faction['tech'],
  region?: number,
): string | undefined {
  if (b.status === 'abandoned') return '放棄された拠点'
  if (b.ring && (i === 0 || i === 1 || (i >= 6 && i <= 14)))
    return '軌道上に天然資源なし'
  if (b.unmanned && i === 3) return '無人採掘基地は食料生産不可'
  if (i < firstPlant) {
    const facility = b.facilities[i]
    if (!facility?.level || facility.type !== facilityName(b, i))
      return facilityName(b, i) + 'が必要'
  }
  if (i < firstFactory && b.damage >= 1) return '施設の修復が必要'
  if (i < firstPlant) return
  if (b.kind === 'station')
    return i === 5 ? undefined : '軌道ステーションに製造設備なし'
  if (b.kind === 'city' && b.bodyId === 'earth') {
    if (
      b.cityFocus !== products[i].name &&
      regionalGaps[(region ?? regionOf(b.id)) % 5][i]
    )
      return i < firstFactory
        ? '域内に採算の取れる鉱床なし'
        : '域内に専用の生産設備なし'
    return
  }
  const t = levels ?? methodTech(b, facilityName(b, i)!, f)
  if (b.unmanned && i >= 18 && i !== material && (i < 34 || i > 36))
    return '有人の生産設備が必要'
  if (i > 5 && i <= 14) {
    const available =
      deposits[b.bodyId] ??
      (environments[b.bodyId]?.medium === 'ice' ? iceDeposits : noDeposits)
    if (!available.includes(i)) return '現地に利用できる資源なし'
    if (i === 13 && t.mining < 4) return '採掘Lv.4以上が必要'
    if (i === 11 && t.mining < 3) return '採掘Lv.3以上が必要'
    if (i === 10 && t.mining < 2) return '採掘Lv.2以上が必要'
  }
  if (installed(b) < lineSize[i]) return lineReason[i]
  if (b.population < workforce[i]) return crewReason[i]
  if ((i === 21 || i === 26) && t.automation < matchingEfficiency[4])
    return efficiencyLabel(matchingEfficiency[4]) + '以上が必要'
  if ((i === 24 || i === 25) && t.automation < matchingEfficiency[3])
    return efficiencyLabel(matchingEfficiency[3]) + '以上が必要'
  if ((i === 22 || i === 23) && t.energy < 2) return '発電・蓄電Lv.2以上が必要'
  if (i === 27 && t.life < 2) return '生命維持Lv.2以上が必要'
  if (i === 28 && t.medicine < 3) return '宇宙医学Lv.3以上が必要'
  if (i === 34 && t.propulsion < 2) return '推進Lv.2以上が必要'
  if (i === 36 && t.navigation < 3) return '航法Lv.3以上が必要'
  if ((i === 37 || i === 38) && t.weapons < 3) return '兵器Lv.3以上が必要'
  if (i === 39 && t.energy < 4) return '発電・蓄電Lv.4以上が必要'
}

// Final demand per 1,000 inhabitants or installed line per 30 days. Intermediate
// demand is derived recursively, not added a second time as final purchases.
const retailOrders = new Float64Array(40)
export const domestic = new Float64Array(40)
domestic[5] = 0.08
domestic[27] = 0.007
domestic[28] = 0.042
domestic[30] = 0.08
domestic[31] = 0.28
domestic[32] = 0.08
export const capital = new Float64Array(40)
capital[20] = nutrientRate
capital[22] = 0.035
capital[23] = 0.022
capital[25] = 0.063
capital[26] = 0.028
capital[27] = 0.01
// Mostly new construction; what a site orders is set by its own projects.
capital[33] = 0.9
capital[34] = 0.015
capital[35] = 0.065
capital[36] = 0.01
capital[37] = 0.022
capital[38] = 0.062
capital[39] = 0.005
// Ways to make construction material. Every site has a use for a different one:
// steel framing where industry is complete, sintered soil bound with metal
// where there is nothing but a mine and a generator, and fibre composites where carbon and resin are.
export const buildMethods: {
  name: string
  level: number
  recipe: [number, number][]
}[] = [
  { name: '鋼構造', level: 1, recipe: products[material].recipe },
  {
    name: '焼結ブロック',
    level: 1,
    // Local soil and slag cost nothing but the power to fuse them.
    recipe: [
      [1, 0.6],
      [2, 6.5],
    ],
  },
  {
    name: '炭素複合材',
    level: 3,
    recipe: [
      [7, 0.85],
      [18, 0.42],
      [2, 1.4],
    ],
  },
]
const buildRecipes = buildMethods.map((m) =>
  Array.from({ length: maxEfficiency + 1 }, (_, level) => ({
    recipe: compileMethod(m.recipe, level, material),
  })),
)
// Change over only for a clear saving, since moulds and presses are replaced.
function chooseBuildMethod(b: Base, f: Faction) {
  const p = b.plant!
  const level = methodTech(b, '建材工場', f).terraform
  const cost = (k: number) => {
    let sum = 0
    for (const [i, n] of buildMethods[k].recipe)
      sum += n * p.price[i] * (p.stock[i] > 0 || p.made[i] > 0 ? 1 : 3)
    return sum
  }
  const now = b.buildMethod ?? 0
  let best = now,
    least = cost(now) * 0.9
  for (let k = 0; k < buildMethods.length; k++) {
    if (k === now || buildMethods[k].level > level) continue
    const c = cost(k)
    if (c < least) {
      least = c
      best = k
    }
  }
  if (best !== now) b.buildMethod = best
}
const generations = Array.from({ length: maxEfficiency + 1 }, (_, level) =>
  products.map((item, i) => ({ recipe: compileMethod(item.recipe, level, i) })),
)
// Temporary references for one synchronous manufacture call. Keep the
// recipe in the same row so allocation and costing use the same inputs.
// A missing shop/gear is also a lookup result, not a reason to look it up again.
export type ProductionLine = {
  workplace?: Workplace
  shop: Business | undefined
  gear: Equipment | undefined
  recipe: [number, number][]
}
const active: ProductionLine[] = generations[1].map(({ recipe }) => ({
  shop: undefined,
  gear: undefined,
  recipe,
}))
const glassRecipes = Array.from({ length: maxEfficiency + 1 }, (_, level) =>
  compileMethod(glassSubstrate, level, 24),
)
// Mines in one geological district share a survey. Keep only the last scaled recipe
// per product; replace it rather than mutating a previous quote in use.
const digs: { work: number; recipe: [number, number][] }[] = []
function digRecipe(b: Base, i: number) {
  const work = diggingAt(b, i)
  if (work === 1) return products[i].recipe
  const previous = digs[i]
  if (previous?.work === work) return previous.recipe
  const recipe = products[i].recipe.map(
    ([r, n]) => [r, n * work] as [number, number],
  )
  digs[i] = { work, recipe }
  return recipe
}
// The compiled catalogue is immutable. A shared line can switch to
// low-power methods, so key the last adjustment by both recipe and ratio.
// Keep the old recipe intact while a different order still references it.
type Recipe = ProductionLine['recipe']
const adjusted = new WeakMap<Recipe, { ratio: number; result: Recipe }>()
function powerRecipe(recipe: Recipe, ratio: number) {
  if (ratio === 1) return recipe
  const last = adjusted.get(recipe)
  if (last?.ratio === ratio) return last.result
  const result = adjustPower(recipe, ratio)
  adjusted.set(recipe, { ratio, result })
  return result
}
export function processRecipe(b: Base, i: number, workplace?: Workplace) {
  if (i < 15) return digRecipe(b, i)
  const name = factoryFor(i)!
  const level = workplace
    ? (workplace.gear?.levels.automation ?? 1)
    : methodAutomation(b, name, 1)
  const recipe = i === 24 && b.plant?.glassBoards ? glassRecipes[level] : i === material
    ? buildRecipes[b.buildMethod ?? 0][level].recipe
    : generations[level][i].recipe
  return powerRecipe(recipe, powerRatio(workplace ? workplace.plot : b.plots?.[name]))
}
// Finance only what the port could actually process with today's stores.
// This is a quote, not a reservation. The production auction still rations inputs.
export function batchQuote(
  b: Base,
  i: number,
  quantity: number,
  site?: Workplace,
  quote?: { recipe: Recipe; quantity: number; inputs: number },
) {
  const p = b.plant!
  const recipe = processRecipe(b, i, site)
  let inputs = 0
  for (let k = 0; k < recipe.length; k++) {
    const j = recipe[k][0], n = recipe[k][1]
    if (!(n > 0)) continue
    const r = resources[j]
    const free = j < 5 ? b.stock[r] - minimumStock * b.reserves[r] : p.stock[j]
    quantity = Math.min(quantity, Math.max(0, free) / n)
    inputs += p.price[j] * n
  }
  if (!quote) return { recipe, quantity, inputs }
  quote.recipe = recipe
  quote.quantity = quantity
  quote.inputs = inputs
  return quote
}
const catalogue = Array.from({ length: products.length - 5 }, (_, i) => i + 5)
// Fertilizer is paid by farms, nuclear fuel by the grid. All remaining
// end-use capital goods compete for appropriations, not every input.
const publicGoods = catalogue.filter((i) => capital[i] && i !== 20 && i !== 39)
const perishables = catalogue.filter((i) => products[i].spoilage > 0)
const safetyMonths = Float64Array.from(products, (product) =>
  product.spoilage > 0.01 ? 2 : product.hazard ? 3 : 4,
)
function requirements(
  orders: Float64Array,
  lines: number[] = catalogue,
  contracts?: Float64Array,
  catalog = active,
) {
  // The two independent ledgers follow exactly the same reverse recipe
  // order. Expand them together, retaining the addition order in each.
  for (let j = lines.length - 1; j >= 0; j--) {
    const i = lines[j], order = orders[i], committed = contracts?.[i] ?? 0
    if (order === 0 && committed === 0) continue
    // Buy an unavailable component as a finished import. The seller,
    // not this port, is responsible for its upstream ingredients.
    const recipe = catalog[i].recipe
    for (let k = 0; k < recipe.length; k++) {
      const part = recipe[k], input = part[0]
      if (order !== 0) orders[input] += order * part[1]
      if (committed !== 0) contracts![input] += committed * part[1]
    }
  }
  return orders
}
// Size the installed textile and household supply chains for replacement
// purchases too. Keep the subsistence basket and actual retail orders intact.
export const normal = requirements(
  capital.map(
    (v, i) => v + domestic[i] * (i === 30 ? 1.7 : i === 32 ? 1.55 : 1),
  ),
)

// Scratch space is completely overwritten on each synchronous invocation.
// Only the supplied Plant and Base carry state between months or saves.
const installedLines = new Uint8Array(products.length)
const running: number[] = []
const suspended: number[] = []
const snapshot = { active, suspended, installed: installedLines }
const closed: number[] = []
const allocation = createAllocation(products)
const replacements = replacementDesk()
const orders = new Float64Array(40),
  wanted = new Float64Array(40),
  commitments = new Float64Array(40),
  enabled = new Uint8Array(40),
  rates = new Float64Array(40),
  supply = new Float64Array(5)
function regionOf(id: string) {
  let code = 0
  for (let i = 0; i < id.length; i++)
    code = (31 * code + id.charCodeAt(i)) >>> 0
  return code
}
// Only a city's selected focus can override the catalogue clusters.
const specialties = regionalGaps.map((_, region) =>
  Float64Array.from(products, (_, i) => {
    const cluster = (region + Math.floor((i - 5) / 3)) % 5
    return cluster === 0 ? 2.05 : cluster === 1 ? 0.48 : 1.26
  }),
)
function advantage(b: Base, f: Faction, i: number, region: number) {
  const id = b.bodyId
  if (b.kind === 'station') return i <= 14 ? 0 : i >= 34 ? 1.4 : 0.55
  if (id === 'earth') {
    // Assign the strongest existing cluster rate to the local specialty.
    if (b.cityFocus === products[i].name) return 2.05
    // Regional skills are fixed to the original site even if it changes hands.
    return specialties[region % 5][i]
  }
  if (id === 'titan' && (i === 14 || i === 6 || (i >= 18 && i <= 20)))
    return 2.85
  if (id === 'mercury' && ((i >= 8 && i <= 11) || i === 23)) return 2.3
  if (id === 'moon' && (i === 10 || i === 16 || (i >= 34 && i <= 36)))
    return 2.6
  if (
    id === 'mars' &&
    (i === 7 || i === 12 || i === 20 || i === 31 || i === 33)
  )
    return 1.75
  if (moons[id]?.parent === 'jupiter' && (i === 5 || i === 25 || i === 26))
    return 1.55
  if (i <= 14) {
    const e = environments[id]
    if (i === 5) return e.medium === 'ice' ? 1.85 : 0.88
    if (i === 6 || i === 7 || i === 14)
      return e.pressure > 0.001 || e.medium === 'ice' ? 0.9 : 0.24
    return e.medium === 'ice' ? 0.46 : 1.28
  }
  return i === 37 || i === 38
    ? 0.65 + f.values.military * 0.008
    : 0.8 + f.values.trade * 0.005
}

function productivity(t: Faction['tech'], i: number) {
  if (i <= 14) return t.mining
  if (i === 28) return t.medicine
  if (i === 21 || i === 24 || i === 36) return t.navigation
  if (i === 27 || i === 31) return t.life
  if (i === 37 || i === 38) return t.weapons
  if (i === 34 || i === 35) return t.shipbuilding
  if (i === 22 || i === 23 || i === 39) return t.energy
  return efficiencyGrade(t.automation)
}

// A region submits one plan. Only a staffed workshop that can actually run
// the recipe contributes throughput. The largest contributor supplies the
// representative recipe and unit cost for the shared order.
export function regionalCapacity(d: District, f: Faction) {
  d.powerRatio.fill(0)
  const installed = d.installed.fill(0)
  const largest = d.largest.fill(0)
  const { market, sites, capacity, output } = d
  for (let j = 0; j < sites.length; j++) {
    const b = sites[j]
    const lines = operatingUnits(b, f) * (1 - b.damage)
    const region = regionOf(b.id)
    const tech = localTech(b, f)
    const producers = factorySites(operatingSites(b))
    const { names, items } = factoryLayout(b)
    for (let k = 0; k < names.length; k++) {
      const name = names[k], i = items[k]
      if (i < 0) continue
      const site = i >= firstPlant ? producers[i] : undefined
      const plot = site ? site.plot : b.plots?.[name]
      const gear = site ? site.gear : b.equipment?.[name]
      const levels = gear?.levels ?? tech
      const line = active[i]
      line.shop = site ? site.shop : b.businesses?.[name]
      line.gear = gear
      line.workplace = site
      if (
        siteRestriction(b, f, i, levels, region) ||
        operatingRestriction(b, i, name, rates, line, plot)
      )
        continue
      const effective = lines * rates[i]
      const n =
        effective *
        advantage(b, f, i, region) *
        (0.93 + 0.15 * productivity(levels, i)) *
        (1 + 0.25 * (gear?.cluster ?? 0))
      if (!(n > 0)) continue
      output[j][i] = n
      capacity[i] += n
      if (i >= 15) d.powerRatio[i] += n * powerRatio(plot)
      d.rates[i] += effective
      installed[i] += lines
      if (n > largest[i]) {
        largest[i] = n
        if (gear) market.equipment![name] = gear
        else delete market.equipment![name]
        if (i === material) market.buildMethod = b.buildMethod
      }
    }
  }
  for (let i = 5; i < 40; i++) {
    if (!capacity[i]) continue
    if (i >= 15) d.powerRatio[i] /= capacity[i]
    d.rates[i] /= installed[i]
    if (i < 15) normalizeOre(d, i)
    else for (const share of output) share[i] /= capacity[i]
  }
}

// Capacity is measured before ore depletion. Use each pit's yield for
// the site's output share, and their harmonic mean for the shared bill.
export function normalizeOre(d: District, i: number) {
  const { sites, market, output, capacity } = d
  let actual = 0
  for (let j = 0; j < sites.length; j++) {
    const share = output[j]
    share[i] /= diggingAt(sites[j], i)
    actual += share[i]
  }
  if (!(actual > 0)) return
  for (const share of output) share[i] /= actual
  market.plant!.digging![i] = capacity[i] / actual
}
const exportPilot = new Float64Array(40)
const pilotQuote = { cost: 0 }
const pilotLine: ProductionLine = { shop: undefined, gear: undefined, recipe: [] }

// After operating lines have reported their needs, quote one possible new
// workshop per missing intermediate. Recipes point to lower product IDs, so
// ascending order never cascades a tentative purchase into another pilot.
function localPilots(b: Base, f: Faction, wanted: Float64Array, district?: District) {
  const p = b.plant!
  const previous = p.pilotOrder
  p.pilotOrder = undefined
  for (let i = firstFactory; i <= lastComponent; i++) {
    const gap = wanted[i] - p.stock[i]
    if (installedLines[i] || gap <= 0) continue
    const abroad = p.prospects ? exportPilot[i] : 0
    if (gap * 0.15 <= abroad) continue
    const name = factoryFor(i)!
    let quoted = false
    for (let k = 0; k < (district?.sites.length ?? 1); k++) {
      const site = district ? district.sites[k] : b
      if (
        site.businesses?.[name] ||
        factoryDelay(site, f) ||
        siteRestriction(site, f, i) ||
        !hasLand(site, f, name, site.factoryProjects)
      )
        continue
      const scale = installed(site)
      const sales = Math.min(gap, normal[i] * scale)
      const pilot = sales * 0.15
      if (pilot <= abroad) continue
      // Each candidate has its own capacity and fixed costs, but all
      // sites in the district would buy from the same market.
      if (!quoted) {
        pilotLine.shop = b.businesses?.[name]
        pilotLine.gear = b.equipment?.[name]
        pilotLine.recipe = processRecipe(b, i)
        quoteProductionCost(b, f, i, pilotLine, pilotQuote)
        quoted = true
      }
      const cost = pilotQuote.cost
      if (p.price[i] <= cost * 1.1) break
      if (sales * (p.price[i] - cost) < fullOverhead(scale, i)) continue
      const recipe = pilotLine.recipe
      for (const [j, n] of recipe) if (j >= 5) wanted[j] += n * (pilot - abroad)
      // Coordinate only the most valuable viable batch at each port.
      // The normal target already includes this demand.
      const margin = (p.price[i] - cost) * pilot
      if (margin > (p.pilotOrder?.margin ?? 0)) {
        const inputs: [number, number][] = []
        for (const [j, n] of recipe) if (j >= 5) inputs.push([j, n * pilot])
        if (inputs.length > 1)
          p.pilotOrder = {
            product: i,
            margin,
            inputs,
            since: previous?.product === i ? previous.since : undefined,
          }
      }
      break
    }
  }
}

const publicBid = new Float64Array(40)
const scratch = { orders, wanted, commitments, publicBid, retailOrders }
function repairStock(b: Base, due: number) {
  if (b.kind !== 'colony') return 0
  return due * (b.damage >= 0.62 ? 7 : 1)
}

// Keep substrate appraisal local to the electronics line. Capturing the
// loop index in forecast would allocate a scope for all 35 commodities.
function chooseBoard(
  b: Base,
  p: Plant,
  level: number,
  navigation: number,
  district?: District,
) {
  const resin = generations[level][24].recipe
  const glass = chooseSubstrate(p, navigation, resin, glassRecipes[level])
  if (glass === !!p.glassBoards) return
  const value = (useGlass: boolean) =>
    processReturn(
      b,
      24,
      useGlass ? glassRecipes[level] : resin,
      glass === useGlass,
      useGlass ? substrateGrade : 1,
      resinRisk(p),
      district?.exposed,
    )
  if ((!glass && navigation < 3) || value(glass) > Math.max(0, value(!glass)))
    p.glassBoards = glass
}

function forecast(
  b: Base,
  f: Faction,
  region: number,
  lines: number,
  init: boolean,
  district?: District,
  reconstruction = 0,
  batch?: Book,
  equipmentLimit?: number,
  expandInMarket = false,
  block?: Region,
) {
  // Each region needs its recipes until the shared monthly call returns.
  // The synchronous TS path can reuse the same scratch book immediately.
  const desk = batch?.desk ?? replacements
  const state = batch?.snapshot ?? snapshot
  const active = state.active
  const p = b.plant!
  // Write directly into this area's order columns. A deferred close
  // must never take the next region's bids or expanded requirements.
  const orders = block?.production.orders ?? scratch.orders
  const wanted = block?.demand.baseline ?? scratch.wanted
  const commitments = block?.demand.committed ?? scratch.commitments
  const publicBid = block?.clearing?.publicBid ?? batch?.publicBid ?? scratch.publicBid
  const retailOrders = block?.clearing?.retail ?? batch?.retailOrders ?? scratch.retailOrders
  publicBid.fill(0)
  const yards = shipyardLevel(b)
  const producers = desk.order(
    b, lines, products[26].price, init ? undefined : f, equipmentLimit, state,
  )
  const works = init
    ? 0
    : (district?.worksTotal ?? materialOrders(b) + reconstruction)
  if (!init) chooseBuildMethod(b, f)
  // Replacement finance already read the installed equipment and
  // suspended workshops in installation order. Screen in catalogue order.
  closed.length = running.length = 0
  const arms = (0.45 + f.values.military / 90) * (b.blockade ? 2.4 : 1)
  enabled.fill(0)
  for (let i = 5; i < 40; i++) {
    // No need to diagnose the site for a line that was never installed.
    const line = active[i]
    if (!installedLines[i]) {
      line.workplace = producers[i]
      line.shop = line.workplace?.shop
      if (line.shop?.state !== '閉鎖' && !p.prospects?.[i] && !district?.capacity[i]) {
        line.gear = undefined
        continue
      }
    }
    const name = factoryFor(i)!
    if (i >= firstFactory && line.shop?.state === '閉鎖') closed.push(i)
    const prepare =
      installedLines[i] || line.shop?.state === '閉鎖' || p.prospects?.[i]
    if (!installedLines[i])
      line.gear = prepare
        ? line.workplace ? line.workplace.gear : b.equipment?.[name]
        : undefined
    rates[i] = 0
    if (district) {
      enabled[i] = district.capacity[i] > 0 ? 1 : 0
      rates[i] = district.rates[i]
    } else
      enabled[i] =
        installedLines[i] &&
        !siteRestriction(b, f, i, line.gear?.levels ?? localTech(b, f), region) &&
        !operatingRestriction(b, i, name, rates, line)
          ? 1
          : 0
    if (enabled[i] && !expandInMarket) running.push(i)
    // Inactive lines have no allocation. Only an installed workshop, a
    // closed firm considering a restart or a new export inquiry needs a recipe.
    if (i < 15 && (installedLines[i] || p.prospects?.[i]))
      line.recipe = digRecipe(b, i)
    if (i >= 15 && prepare) {
      const level = line.gear?.levels.automation ?? 1
      if (i === 24 && enabled[i] && !init && b.kind === 'colony') {
        chooseBoard(b, p, level, line.gear?.levels.navigation ?? 1, district)
      }
      line.recipe =
        i === 24 && p.glassBoards
          ? glassRecipes[level]
          : i === material
            ? buildRecipes[b.buildMethod ?? 0][level].recipe
            : generations[level][i].recipe
      const ratio = district
        ? district.powerRatio[i] || 1
        : powerRatio(line.workplace ? line.workplace.plot : b.plots?.[name])
      line.recipe = powerRecipe(line.recipe, ratio)
    }
  }
  for (let j = 0; j < publicGoods.length; j++) {
    const i = publicGoods[j]
    let demand = capital[i] * lines
    if (b.unmanned && (i === 27 || i === 37 || i === 38)) demand = 0
    if (i === 26) demand *= 0.85
    if (i === 27 && b.bodyId !== 'earth') demand *= 1.8
    // Public works buy material only for projects that exist.
    if (i === material && !init) demand = works
    if (i >= 34 && i <= 36) demand *= yards ? 0.36 + 0.6 * yards : 0
    if (i === 37 || i === 38) demand *= arms
    // At setup these are inherited stock targets only. Later equipment
    // withdrawals require a prior appropriation or funded replacement.
    publicBid[i] = demand
  }
  let fertilizer = b.unmanned ? 0 : capital[20] * lines
  if (!init) {
    const farm = b.businesses?.[b.facilities[3]?.type]
    const room =
      farm && farm.state !== '閉鎖' && !farm.arrears
        ? Math.max(0, farm.reserves - (farm.payroll ?? 0)) * 0.12 +
          Math.max(0, farm.revenue ?? 0) * 0.04
        : 0
    fertilizer = Math.min(fertilizer, room / p.price[20])
    governmentBids(p, publicBid)
    p.buildGrant = publicBid[material] * p.price[material]
    // Collected by the builders themselves once the market has cleared.
    publicBid[material] = 0
  }
  const inquiries = init ? undefined : p.inquiries
  const contracts = b.supplyOrders || inquiries
  orders.set(desk.budget)
  for (const i of basket) orders[i] += retailOrders[i]
  orders[20] += fertilizer
  for (const i of publicGoods) orders[i] += publicBid[i]
  wanted.set(orders)
  if (contracts) {
    for (let i = 0; i < 40; i++)
      commitments[i] = Math.max(0, b.supplyOrders?.[i] ?? 0) + (inquiries?.[i] ?? 0)
  } else commitments.fill(0)
  if (!init && b.kind === 'colony')
    wanted[20] = Math.max(wanted[20], farmInquiry(b, lines))
  // Firms that would buy robots at a normal price, but not at a port that has
  // none, still give traders a reason to bring some.
  p.robotBid = undefined
  const queue = desk.waiting()
  if (!init && queue.units) {
    // The port bids what most of its customers can pay.
    if (queue.units > wanted[26]) p.robotBid = queue.worth
    wanted[26] += queue.units
  }
  wanted[material] += works
  // The repair invoice is already included in demand. Withhold it from
  // equipment replacements without issuing another purchase order.
  allocation.reserved[material] = 0
  if (!init) {
    if (district)
      for (const site of district.sites) {
        const due = repairUnits(site, f)
        wanted[material] += homeRepairs(site) + due
        allocation.reserved[material] += repairStock(site, due)
      }
    else {
      const due = repairUnits(b, f)
      wanted[material] += homeRepairs(b) + due
      allocation.reserved[material] = repairStock(b, due)
    }
  }
  if (init || (b.grid?.tech && b.grid.tech >= 3))
    wanted[39] += Math.max(0, b.normalEnergy * 0.0008 - (b.grid?.nuclear ?? 0))
  // Shipbuilders reserve components for actual hull orders. Only routine
  // servicing consumes a fraction of the monthly plan without a launch.
  for (let i = 34; i <= 36; i++) orders[i] *= 0.1
  // A mothballed plant with a prospective margin can bid for inputs
  // for one test batch. Without this bid an imported ingredient could
  // never return once the last local user has stopped production.
  for (const i of suspended) {
    if (
      !orders[i] ||
      p.price[i] <= 1.1 * (p.productionCost?.[i] ?? Infinity) ||
      siteRestriction(b, f, i, active[i].gear?.levels, region)
    )
      continue
    for (const [j, n] of active[i].recipe) wanted[j] += orders[i] * n * 0.35
  }
  // Conditional quotes for missing inputs of a viable restart. Only plan
  // a pilot lot. No inventory moves until the normal trading desk buys it.
  if (!init)
    for (const i of closed) {
      if (!orders[i] || enabled[i] || p.stock[i] >= orders[i]) continue
      if (
        p.price[i] <= 1.1 * (p.productionCost?.[i] ?? Infinity) ||
        siteRestriction(b, f, i, active[i].gear?.levels, region)
      )
        continue
      const pilot = Math.min(orders[i] - p.stock[i], normal[i] * lines) * 0.15
      for (const [j, n] of active[i].recipe) wanted[j] += n * pilot
    }
  // Pool pilot lots by ingredient at this port. A larger prospective
  // margin can carry more inventory, up to half a month's export volume.
  // The normal order book subtracts stores and cargo already in transit.
  if (!init && p.prospects) {
    exportPilot.fill(0)
    for (const key in p.prospects) {
      const i = Number(key)
      if (installedLines[i]) continue
      const { price, volume } = p.prospects[i]
      quoteProductionCost(b, f, i, active[i], pilotQuote)
      const cost = pilotQuote.cost
      if (!(price > cost)) continue
      const pilot = volume * clamp(1 - cost / price, 0.5, 0.15)
      exportPilot[i] = pilot
      for (const [j, n] of active[i].recipe) if (j >= 5) wanted[j] += n * pilot
    }
  }
  // Colonies need the expanded shopping list for prospective local lines.
  if (!expandInMarket) requirements(wanted, running, contracts ? commitments : undefined, active)
  if (!init && b.kind === 'colony') localPilots(b, f, wanted, district)
}

// Basic goods are on sale to every facility, except the stock that keeps
// residents alive. Who gets them is settled by the bids below, not by a quota.
function offers(b: Base, p: Plant, opening: boolean) {
  for (let i = 0; i < 5; i++) {
    const r = resources[i],
      held = b.stock[r]
    supply[i] = Math.max(0, held - minimumStock * b.reserves[r])
    if (!opening) p.stock[i] = held
  }
}
// Price of an operating line, before stock pressure and competition.
export function operatingAnchor(base: number, cost: number, basis: number) {
  return 0.28 * base + 0.48 * cost + 0.24 * basis
}
export function stockPressure(stockRatio: number, shortage: number) {
  return clamp(1.82 / (0.4 + stockRatio) + 1.5 * shortage, 5, 0.38)
}
// Opening inventories and the basic resource plan have their own rules.
// At a normal closing all 40 forecasts read the same previous month.
function prepareDemand(
  c: Region['demand'],
  b: Base,
  p: Plant,
  desk: ReturnType<typeof replacementDesk>,
  expandInMarket: boolean,
  inputs?: Float64Array,
) {
  const trend = (p.useTrend ??= numericRow(p.price.length))
  // Opening consumption must be copied before dock orders reset p.used.
  c.observed.set(p.used)
  c.replacements.set(desk.budget)
  c.months.set(safetyMonths)
  c.pantry.fill(0)
  if (b.kind !== 'city' && !b.unmanned)
    c.pantry[rations] = (basicDemand(b, 3, 0) / 30) * pantryDays
  if (inputs) inputs[0] = expandInMarket ? 1 : 0
  if (expandInMarket && inputs) {
    for (let i = 0; i < 5; i++) inputs[i + 1] = basicDemand(b, i, 0)
  } else {
    for (let i = 0; i < 5; i++) c.baseline[i] = basicDemand(b, i, c.baseline[i])
  }
  for (let i = 0; i < 5; i++) c.previous[i] = trend[i] ?? 0
}

// A monthly plan uses last month's posted prices. Inputs physically leave
// inventory before the next process sees it. No intermediate is sold twice.
export function manufacture(
  b: Base,
  f: Faction,
  p: Plant,
  init: boolean,
  rivals = 0,
  district?: District,
  reconstruction = 0,
  batchIndex?: number,
  equipmentLimit?: number,
  world?: World,
  terms?: Float64Array,
): Prepared | undefined {
  const available = (p.available ??= numericRow(products.length))
  if (b.status === 'abandoned') {
    clearRow(available)
    return
  }
  const lines =
    b.industry ?? (b.unmanned ? 100 : Math.max(0.02, b.population / 1000))
  const region = regionOf(b.id)
  const customers = b.unmanned ? 0 : (b.population + (b.visitors ?? 0)) / 1000
  const h = init ? undefined : b.households
  const targetGoods = h?.aspirations?.factor ?? 1
  const monthly = !init ? engine?.production : undefined
  if (monthly && batchIndex === undefined) {
    engine?.resident?.clear()
    const sites = district?.sites.length ?? 1
    monthly.begin(1, sites, monthly.combined ? monthlyWords(1, sites, district ? sites : 0) : 0)
  }
  const block = monthly?.area(batchIndex ?? 0)
  const batch = monthly ? prepareMarket(b) : undefined
  const retailOrders = block?.clearing?.retail ?? batch?.retailOrders ?? scratch.retailOrders
  // The Wasm arena can be reassigned after growth or a district split.
  if (block?.clearing) retailOrders.fill(0)
  // Only the six household goods can carry retail demand. Every basket
  // entry (including oxygen and durable overrides) is replaced each time.
  for (const i of basket) {
    retailOrders[i] =
      domestic[i] *
      customers *
      (h
        ? priority(i)
          ? h.essentials * attainable(b, i)
          : h.extra * targetGoods
        : 1)
  }
  if (h?.clothingOrder != null) retailOrders[30] = h.clothingOrder
  if (h?.preparedOrder != null) retailOrders[31] = h.preparedOrder
  if (h?.durableOrder != null) retailOrders[32] = h.durableOrder
  const lots = (p.inputLots ??= [])
  lots.length = 0
  if (!init) {
    p.privateOrders = p.publicOrders = p.nutrientBill = 0
    for (let i = 0; i < 5; i++)
      if (p.inputs[i] > 0) lots.push(1, i, p.inputs[i])
  }
  if (!init && b.cycles) retailOrders[5] = recoverOxygen(b, retailOrders[5])
  const priorGlass = !!p.glassBoards
  const expandInMarket = !!block?.clearing && b.kind !== 'colony'
  forecast(b, f, region, lines, init, district, reconstruction, batch, equipmentLimit, expandInMarket, block)
  const estimates = (p.forecast ??= numericRow(products.length))
  const plans = (p.plan ??= numericRow(products.length))
  if (batch && block && monthly) {
    prepareDemand(block.demand, b, p, batch.desk, expandInMarket, block.clearing?.demandInputs)
    const firstPair = monthly.cursor
    const opening = prepareProduction(monthly, block, batch, b, f, p, district, priorGlass, lines, region, batchIndex)
    const market = block.clearing
    if (market) {
      const values = market.values
      values[0] = 1
      values[1] = rivals
      values[2] = p.robotBid ?? -1
      values[3] = customers
      values[4] = targetGoods
      values[5] = b.unmanned ? 1 : 0
      values[6] = b.cycles ? 1 : 0
      values[7] = b.cycles?.oxygenReserve ?? 0
      values[8] = b.cycles?.oxygenReturned ?? 0
      values[9] = b.industry ?? Math.max(0.02, b.population / 1000)
      values[10] = h?.basics ?? 0
      values[11] = p.warrant?.civil ?? -1
      values[12] = p.warrant?.delivered ?? -1
    }
    const tasks = monthly.combined
      ? prepareMonthlyBatch(monthly, block, b, district?.sites ?? batch.single, district,
          batch.lines, normal, firstPair, f, batch, world, terms)
      : undefined
    const prepared = {
      tasks,
      opening,
      monthly,
      block,
      batch,
      b,
      f,
      district,
      rivals,
      customers,
      targetGoods,
    }
    if (batchIndex !== undefined) return prepared
    monthly.run()
    finishProduction(prepared)
    return
  }
  for (let i = 0; i < 5; i++) {
    const r = resources[i]
    estimates[i] =
      forecastUse(p, i, basicDemand(b, i, wanted[i]), init) + commitments[i]
    if (init)
      plans[i] =
        30 *
        Math.max(
          0,
          b.balance[r] +
            basicDemand(b, i, 0) / 30 -
            (b.maintenance?.[r] ?? 0) / 30,
        )
  }
  for (let i = 5; i < 40; i++) {
    const product = products[i]
    const months = safetyMonths[i]
    const local = Math.max(
      replacements.budget[i],
      forecastUse(p, i, wanted[i], init),
    )
    estimates[i] = local + commitments[i]
    // Build only one shipment of firm orders into the safety stock.
    const target = (p.target[i] =
      Math.max(local, enabled[i] ? normal[i] * lines * 0.12 : 0) * months +
      commitments[i] +
      (i === rations && b.kind !== 'city' && !b.unmanned
        ? (basicDemand(b, 3, 0) / 30) * pantryDays
        : 0) +
      // Hold a full cargo for merchants, one month of which is ordered above.
      (cargoMonths - 1) * (init ? 0 : (p.inquiries?.[i] ?? 0)))
    plans[i] = init && enabled[i] ? estimates[i] : 0
    if (init) {
      p.price[i] = product.price
      // Earth inherits installed stocks. A founding mission brings starter
      // consumables, not a fully stocked industrial distribution network.
      p.stock[i] =
        target *
        (b.kind === 'city' && (i === 30 || i === 32)
          ? 1
          : b.kind === 'city' || (i === rations && b.kind === 'station')
            ? 0.63
            : domestic[i]
              ? 0.16
              : 0)
    }
  }
  ensureDockStock(b, p)
  if (!init) for (const m of [p.made, p.inputs, p.used]) m.fill(0, 5)
  // Already taken from the store during the period
  if (!init) p.used[rations] = p.rations ?? 0
  allocation.order(b, p, init, district?.sites)
  initializeCosts(p)
  offers(b, p, init)
  // Use only the surplus of each individual grid, never offset a short
  // city's deficit against power another site can safely sell.
  if (!init && district && b.kind === 'colony') supply[2] = district.exposed[2]
  const capacity =
    operatingUnits(b, f) * (1 - b.damage) * (b.blockade ? 0.55 : 1)
  const storage = storageDecay(b, f)
  const spare = 0.2 + f.values.trade * 0.005
  available.fill(0, 5)
  p.halted!.fill(true, 5)
  if (!init) {
    allocation.quantity.fill(0, 5)
    const losses = (p.spoiled ??= numericRow(40))
    losses.fill(0, 5)
    // Imported goods and the dock's private stores age even without a line.
    for (const i of perishables) {
      const stored = p.stock[i]
      if (!stored && !b.dockParts && !district) continue
      const decay = products[i].spoilage * storage
      if (!decay) continue
      const spoiled = Math.min(
        stored,
        decay * (stored + Math.max(0, stored - 2 * p.target[i])),
      )
      p.stock[i] -= spoiled
      p.used[i] += spoiled
      losses[i] = spoiled
      if (district) {
        if (i === 24 || (i >= 34 && i <= 36))
          for (const site of district.sites)
            losses[i] += spoilDock(site, i, decay)
      } else losses[i] += spoilDock(b, i, decay)
    }
  }
  // An idle kiln may draw for repairs from the local reserve. No other
  // industry can spend this power. Keep a quarter of the target intact.
  let repairPower = 0
  if (
    !init && enabled[material] &&
    b.kind === 'colony' &&
    !district &&
    !supply[2] &&
    p.stock[material] < allocation.reserved[material]
  ) {
    const energy = active[material].recipe.find(([r]) => r === 2)
    if (energy)
      repairPower = Math.min(
        Math.max(0, b.stock.energy - b.reserves.energy * 0.25),
        (allocation.reserved[material] - p.stock[material]) * energy[1],
      )
  }
  for (const i of running) {
    const target = p.target[i]
    if (init) p.halted![i] = false
    // Forecast with last month's acquisition costs and current bids. The
    // actual cost is posted after upstream purchases have been mixed in.
    const cost = Math.max(0.001, p.productionCost![i])
    const local = p.price[i] - (p.freight?.[i] ?? 0)
    const margin = clamp(local / cost - 1, 2, -1)
    const premium = clamp(margin, 1)
    // Producers can clear existing stock at a loss. Severe sustained
    // discounts idle the line until scarcity or lower costs revive it.
    const paused =
      margin < -0.7 || (margin < -0.28 && p.stock[i] >= 0.6 * target)
    // The line remains in the costing and learning passes below.
    if (paused && !init) continue
    const location = advantage(b, f, i, region)
    const gear = active[i].gear
    const tech = district
      ? 1
      : 0.93 + 0.15 * productivity(gear?.levels ?? localTech(b, f), i)
    const setup = i === 24 && priorGlass !== !!p.glassBoards
    const commercial = paused
      ? 0
      : clamp(0.9 + 0.52 * margin, 1.34, 0.16) * (setup ? changeRate : 1)
    const rate = rates[i]
    const throughput = district
      ? district.capacity[i] *
        normal[i] *
        commercial *
        (i < 15 ? 1 / diggingAt(b, i) : 1) *
        (1 + 0.35 * (h?.spillover ?? 0))
      : capacity *
        normal[i] *
        tech *
        location *
        commercial *
        rate *
        (i < 15 ? 1 / diggingAt(b, i) : 1) *
        (1 + 0.35 * (h?.spillover ?? 0)) *
        (1 + 0.25 * (gear?.cluster ?? 0))
    let requested = 0
    if (!init) {
      const buffer = target * (1 + premium * spare * Math.min(2, location))
      const plan = Math.max(0, estimates[i] + (buffer - p.stock[i]) * 0.36)
      requested = plans[i] = Math.min(
        // More equipment raises supply, not orders.
        plan * Math.min(1, rate),
        throughput,
        Math.max(0, target * 2.5 - p.stock[i]),
      )
      p.halted![i] = paused || (plan > 0 && throughput <= 0)
    }
    allocation.screen(
      p, i, active[i].recipe, supply, repairPower, requested,
      active[i].shop, available, throughput,
    )
  }
  if (init) return
  allocation.bid(b, p, active, running)
  for (let j = 0; j < running.length; j++) {
    const i = running[j]
    const recipe = active[i].recipe
    if (i === material) supply[2] += repairPower
    const made = allocation.release(i, p, recipe, supply)
    if (i === material) supply[2] -= repairPower
    updateProductionCost(b, f, i, active[i], allocation.quote)
    if (!(made > 0)) {
      if (p.stock[i] < p.target[i]) p.halted![i] = true
      continue
    }
    for (let k = 0; k < recipe.length; k++) {
      const r = recipe[k][0],
        qty = recipe[k][1] * made
      if (r < 5) supply[r] = Math.max(0, supply[r] - qty)
      p.stock[r] = Math.max(0, p.stock[r] - qty)
      p.used[r] += qty
      p.inputs[r] += qty
      lots.push(i, r, qty)
    }
    produceGrade(b, p, i, made, active[i])
    mixProduction(p, i, p.stock[i], made)
    p.made[i] = made
    p.stock[i] += made
    allocation.supply(b, p, i, district?.sites)
  }
  if (!district) learnLocalProduction(b, lines)
  // Emergency electrolysis draws from the drinking-water reserve when
  // commercial plants cannot bid for inputs. Use only idle line capacity
  // and produce just the unmet respiration order, never export stock.
  if (b.cycles && !b.unmanned && enabled[5] && orders[5] > p.stock[5]) {
    const lifeCapacity = Math.max(0, capacity * rates[5] * 0.15 - p.made[5])
    let breatheNow = Math.min(lifeCapacity, orders[5] - p.stock[5])
    for (const [id, quantity] of products[5].recipe)
      breatheNow = Math.min(
        breatheNow,
        Math.max(0, p.stock[id] - 0.025 * b.reserves[resources[id]]) / quantity,
      )
    if (breatheNow > 0) {
      for (const [id, quantity] of products[5].recipe) {
        const input = quantity * breatheNow
        p.stock[id] -= input
        p.used[id] += input
        p.inputs[id] += input
        lots.push(5, id, input)
      }
      mixProduction(p, 5, p.stock[5], breatheNow)
      p.stock[5] += breatheNow
      p.made[5] += breatheNow
      p.halted![5] = false
    }
  }
  for (let i = 0; i < 5; i++) b.stock[resources[i]] = p.stock[i]
  settleProducts(b, f, p, h, customers, targetGoods, rivals)
}

function inventoryBasis(p: Plant, i: number) {
  // Only remove the direct leg for separate posting. Upstream freight and
  // all prior tariffs stay in historical acquisition and manufacturing cost.
  // Old inventories without a breakdown only tracked final-leg freight.
  const embedded = p.embeddedFreight![i]
  const direct = Math.min(embedded, p.stockFreight?.[i] ?? embedded)
  return Math.max(0, p.unitCost![i] - direct)
}

function purchase(p: Plant, i: number) {
  return Math.min(orders[i], Math.max(0, p.stock[i] - allocation.reserved[i]))
}

function ensureDockStock(b: Base, p: Plant) {
  // A closed dock with a live inquiry bids for a starter lot. This
  // creates import demand, never inventory or a working construction slot.
  if (
    b.businesses?.造船所?.state === '閉鎖' &&
    b.yardActivity?.quoted !== undefined
  ) {
    const parts = hullParts(24)
    for (let j = 0; j < shipParts.length; j++) {
      const i = shipParts[j]
      p.target[i] = Math.max(p.target[i], parts[j])
    }
  }
}

// Only one forecast is being assembled at a time. Keep the order book and
// exact recipes needed for later settlement separate for each live market.
function marketBook(b: Base) {
  const lines = generations[1].map<ProductionLine>(({ recipe }) => ({
    recipe, gear: undefined, shop: undefined, workplace: undefined,
  }))
  return {
    desk: replacementDesk(),
    single: [b],
    dockLosses: [] as number[],
    publicBid: new Float64Array(40),
    retailOrders: new Float64Array(40),
    lines,
    snapshot: { active: lines, suspended, installed: installedLines },
  }
}
type Book = ReturnType<typeof marketBook>
const books = new WeakMap<Base, Book>()
function prepareMarket(b: Base) {
  let book = books.get(b)
  if (!book) books.set(b, (book = marketBook(b)))
  return book
}

type Monthly = NonNullable<typeof engine>['production']
type Prepared = {
  tasks?: ReturnType<typeof prepareMonthlyBatch>
  opening?: Float64Array
  monthly: Monthly
  block: Region
  batch: Book
  b: Base
  f: Faction
  district?: District
  rivals: number
  customers: number
  targetGoods: number
}

function prepareProduction(
  monthly: Monthly,
  block: Region,
  book: Book,
  b: Base,
  f: Faction,
  p: Plant,
  district: District | undefined,
  priorGlass: boolean,
  lines: number,
  region: number,
  batchIndex?: number,
) {
  const c = block.production
  const sites = district?.sites ?? book.single
  const market = block.clearing
  if (market) market.domestic.set(domestic)
  // Dock requirements are a floor on the forecast target. Hold opening
  // deliveries before computing spoilage, as in the standalone path.
  p.target.fill(0, 5)
  ensureDockStock(b, p)
  p.made.fill(0, 5)
  p.inputs.fill(0, 5)
  p.used.fill(0, 5)
  p.used[rations] = p.rations ?? 0
  allocation.order(b, p, false, district?.sites)
  initializeCosts(p)
  offers(b, p, false)
  if (district && b.kind === 'colony') supply[2] = district.exposed[2]
  const capacity =
    operatingUnits(b, f) * (1 - b.damage) * (b.blockade ? 0.55 : 1)
  const storage = storageDecay(b, f)
  const index = f.priceTerms?.index ?? 1
  const losses = (p.spoiled ??= numericRow(40))
  losses.fill(0, 5)
  c.floor.set(p.target)
  c.reserved.set(allocation.reserved)
  c.supply.set(supply)
  c.previousCost.set(p.productionCost!)
  const opening = batchIndex === undefined ? undefined :
    engine?.resident?.bind(batchIndex,sites,p,block)
  // A combined district has its own transient plant. Independent plants
  // can be read and settled in place, keeping opening stock for grading.
  const state = engine?.world?.state
  if (market) {
    const src = market.sources
    src[0] = 0
    if (state && !district) {
      src[1] = state.address(p.price)
      src[2] = state.address(p.unitCost)
      src[3] = state.address(p.embeddedFreight)
      src[4] = state.address(p.stockFreight)
      if (src[1] && src[2] && src[3] && src[4]) src[0] = state.address(p.stock)
    }
  }
  if (!opening) {
    c.used.set(p.used)
    c.inputs.set(p.inputs)
    if (!market?.sources[0]) {
      c.stock.set(p.stock)
      c.price.set(p.price)
      c.unitCost.set(p.unitCost!)
      c.embedded.set(p.embeddedFreight!)
      if (p.stockFreight) c.freight.set(p.stockFreight)
      else c.freight.fill(-1)
    }
  }
  for (let i = 0; i < 5; i++) c.floor[i] = 0.025 * b.reserves[resources[i]]
  block.costs.enabled.set(enabled)
  const demand = block.demand
  const trend = p.useTrend!
  for (let i = 5; i < 40; i++) {
    const line = book.lines[i]
    const inquiries = p.inquiries?.[i] ?? 0
    demand.previous[i] = trend[i] ?? 0
    demand.minimum[i] = enabled[i] ? normal[i] * lines * 0.12 : 0
    demand.cargo[i] = (cargoMonths - 1) * inquiries
    block.prices.base[i] = products[i].price * index
    if (market) market.netback[i] = p.netback?.[i] ?? 0
    c.exFreight[i] = p.price[i] - (p.freight?.[i] ?? 0)
    c.exports[i] = cargoMonths * inquiries
    c.decay[i] = products[i].spoilage * storage
    if (enabled[i]) {
      const location = advantage(b, f, i, region)
      const gear = line.gear
      const levels = gear?.levels ?? localTech(b, f)
      prepareLineCost(
        block.costs, b, i, line,
        levels.automation ?? localTech(b, f).automation ?? 1, !market,
      )
      const tech = district
        ? 1
        : 0.93 + 0.15 * productivity(levels, i)
      c.location[i] = location
      c.throughputBase[i] = district
        ? district.capacity[i] * normal[i]
        : capacity * normal[i] * tech * location
      c.clusterFactor[i] = district ? 1 : 1 + 0.25 * (gear?.cluster ?? 0)
      c.rate[i] = rates[i]
      c.setup[i] = i === 24 && priorGlass !== !!p.glassBoards ? changeRate : 1
      const shop = line.shop
      c.limited[i] = 0
      if (shop?.revenue !== undefined && installedLines[i]) {
        c.limited[i] = 1
        c.cash[i] = Math.max(0, shop.reserves) + shop.revenue
      }
      for (let j = 0; j < line.recipe.length; j++) {
        const pair = line.recipe[j]
        monthly.add(pair[0], pair[1])
      }
    }
    c.recipeEnd[i] = monthly.cursor
  }
  for (const [id, amount] of products[5].recipe) monthly.add(id, amount)
  const start = monthly.cursor
  // Input pairs are followed by four rows of dock stocks, in site order.
  let dockCount = 0
  for (const i of shipParts) {
    for (const site of sites) {
      book.dockLosses[dockCount++] = c.decay[i] ? spoilDock(site, i, c.decay[i]) : 0
      monthly.add(dockTarget(site, i), dockHeld(site, i))
    }
  }
  const repair =
    enabled[material] && b.kind === 'colony' && !district && !supply[2]
  const params = block.params
  params[0] = district ? 1 : 0
  params[1] = b.recovery ? 1 : 0
  params[2] = 1 + 0.35 * (b.households?.spillover ?? 0)
  params[3] = 0.2 + f.values.trade * 0.005
  params[4] = repair ? Math.max(0, b.stock.energy - b.reserves.energy * 0.25) : 0
  params[5] = b.cycles && !b.unmanned && enabled[5] ? capacity * rates[5] * 0.15 : 0
  params[6] = 0
  params[7] = start
  params[8] = sites.length
  return opening
}

export function finishProduction(prepared: Prepared) {
  const {
    monthly,
    block,
    batch,
    b,
    f,
    district,
    customers,
    targetGoods,
    rivals,
  } = prepared
  const {
    demand,
    costs,
    production: c,
    emergencyMade: emergency,
    dockStart,
  } = block
  const p = b.plant!
  const lots = p.inputLots!
  const sites = district?.sites ?? batch.single
  const market = block.clearing
  const resident = market?.sources[0] ? market.opening : undefined
  const prices = market ? (p.salePrice ?? numericRow(40)) : undefined
  let freight = p.freight
  for (let i = 0; i < 40; i++) {
    p.useTrend![i] = demand.trend[i]
    if (!prepared.opening) {
      p.forecast![i] = demand.estimate[i]
      p.inputs[i] = c.inputs[i]
      p.used[i] = c.used[i]
    }
    if (i < 5) {
      b.stock[resources[i]] = c.stock[i]
      if (!resident) p.stock[i] = c.stock[i]
      continue
    }
    p.target[i] = demand.target[i]
    p.plan![i] = c.plan[i]
    p.available![i] = c.available[i]
    p.halted![i] = !!c.halted[i]
    p.spoiled![i] += c.spoiled[i]
    if (costs.enabled[i]) {
      p.productionCost![i] = costs.total[i]
      p.productionFreight![i] = c.costFreight[i]
    }
    const made = c.made[i]
    if (made > 0) {
      const line = batch.lines[i]
      for (let j = 0; j < line.recipe.length; j++) {
        const input = line.recipe[j]
        lots.push(i, input[0], input[1] * made)
      }
      if (!prepared.tasks) {
        const held = (resident ?? prepared.opening ?? p.stock)[i] - c.spoiled[i]
        produceGrade(b, p, i, made, line, held)
      }
    }
    if (!resident && !prepared.opening && (made > 0 || (i === 5 && emergency > 0))) {
      p.unitCost![i] = c.unitCost[i]
      p.embeddedFreight![i] = c.embedded[i]
      if (p.stockFreight) p.stockFreight[i] = c.freight[i]
    }
    p.made[i] = made
    if (!resident && !prepared.opening) p.stock[i] = c.stock[i]
    if (market) {
      // The closing quote reads the newly mixed direct freight, but
      // this month's sales still use the opening price.
      prices![i] = c.price[i]
      const unit = p.stockFreight?.[i] ?? 0
      if (unit || freight) (freight ??= numericRow(products.length))[i] = unit
      if (!resident) p.price[i] = market.next[i]
    }
  }
  for (let j = 0; j < shipParts.length; j++) {
    for (let k = 0; k < sites.length; k++) {
      const site = sites[k]
      p.spoiled![shipParts[j]] += batch.dockLosses[j * sites.length + k]
      const held = monthly.value(dockStart + j * sites.length + k)
      if (held || site.dockParts)
        (site.dockParts ??= numericRow(shipParts.length))[j] = held
    }
  }
  if (prepared.tasks) applyGrades(p, prepared.tasks.grades)
  if (prepared.tasks) applyLearning(sites, prepared.tasks.learning)
  else if (!district) learnLocalProduction(b, installed(b), batch.lines)
  if (emergency > 0) {
    for (const [id, units] of products[5].recipe)
      lots.push(5, id, units * emergency)
    p.made[5] = c.made[5] + emergency
  }
  if (market) {
    const [
      reserve, , , household, civil, defense, essential, total, durable,
      nutrient, oxygen, coverage, welfare, factory, network, routine,
    ] = market.result
    if (c.purchased[20] > 0) lots.push(3, 20, c.purchased[20])
    if (b.cycles) {
      b.cycles.fertilizer = nutrient
      if (!b.unmanned) {
        b.cycles.oxygenReserve = reserve
        b.cycles.oxygenUsed = oxygen
        b.cycles.oxygenCoverage = coverage
      }
    } else p.nutrientBill = nutrient
    if (p.warrant) {
      if (civil >= 0) p.warrant.civil = civil
      if (defense >= 0) p.warrant.delivered = defense
    }
    p.publicOrders = total
    p.household = household
    p.essentialPaid = essential
    if (b.households && durable >= 0) b.households.durableBought = durable
    p.salePrice = prices
    if (freight) p.freight = freight
    batch.desk.delivered.set(market.filled)
    batch.desk.settle(b, f, { factory, network, routine })
    p.welfare = welfare
    return
  }
  settleProducts(
    b,
    f,
    p,
    b.households,
    customers,
    targetGoods,
    rivals,
    prepared,
  )
}

function quoteAt(anchor: number, pressure: number, competition: number, base: number) {
  return clamp((anchor * pressure) / competition, base * 16, base * 0.1)
}

function settleProducts(
  b: Base,
  f: Faction,
  p: Plant,
  h: Base['households'],
  customers: number,
  targetGoods: number,
  rivals: number,
  prepared?: Prepared,
) {
  const batch = prepared?.block.prices
  const demand = prepared?.block.production.orders ?? orders
  const bids = prepared?.batch.publicBid ?? publicBid
  const retail = prepared?.batch.retailOrders ?? retailOrders
  const desk = prepared?.batch.desk ?? replacements
  const operating = prepared?.block.costs.enabled ?? enabled
  const lots = p.inputLots!
  const competition = 1 + 0.018 * Math.min(rivals, 10)
  const index = f.priceTerms?.index ?? 1
  // Basic household deliveries are metered separately from industrial
  // inputs. Value them at the local tax-exclusive price at closing.
  p.household = b.households?.basics ?? 0
  p.essentialPaid = p.household
  const prices = (p.salePrice ??= numericRow(40))
  let needs = 0,
    served = 0
  for (let i = 5; i < 40; i++) {
    prices[i] = p.price[i]
    const purchased = prepared
      ? prepared.block.production.purchased[i]
      : purchase(p, i)
    if (desk.budget[i] > 0 && demand[i] > 0)
      desk.delivered[i] = purchased / demand[i]
    if (demand[i] > 0 && bids[i]) {
      const fraction = i >= 34 && i <= 36 ? 0.1 : 1
      const actual = p.price[i] * purchased * ((fraction * bids[i]) / demand[i])
      p.publicOrders! += actual
      if (p.warrant && i >= 34)
        p.warrant.delivered = (p.warrant.delivered ?? 0) + actual
      else if (p.warrant) p.warrant.civil = (p.warrant.civil ?? 0) + actual
    }
    p.stock[i] -= purchased
    p.used[i] += purchased
    if (i === 20) {
      p.inputs[i] += purchased
      if (purchased > 0) lots.push(3, i, purchased)
      if (!b.cycles) p.nutrientBill = purchased * p.price[i]
      if (b.cycles)
        b.cycles.fertilizer = nutrientCoverage(
          purchased,
          b.industry ?? Math.max(0.02, b.population / 1000),
        )
    }
    if (i === 5 && b.cycles) breathe(b, purchased, demand[i])
    if (domestic[i] && !b.unmanned) {
      // Some goods (notably medical supplies) have both household and
      // capital orders. Ration the delivered quantity pro rata, before repricing.
      if (demand[i] > 0) {
        const paid = purchased * Math.min(1, retail[i] / demand[i]) * p.price[i]
        if (i === 32 && h)
          h.durableBought = purchased * Math.min(1, retail[i] / demand[i])
        p.household += paid
        if (priority(i)) p.essentialPaid += paid
      }
      const weight = i === 5 || i === 28 || i === 27 ? 2 : 1
      const affordability = customers
        ? Math.min(
            1,
            retail[i] /
              (domestic[i] * customers * (priority(i) ? 1 : targetGoods)),
          )
        : 1
      served +=
        weight *
        (i === 5 && b.cycles && customers
          ? Math.min(1, b.cycles.oxygenUsed / (domestic[5] * customers))
          : affordability * (demand[i] > 0 ? purchased / demand[i] : 1))
      needs += weight
    }
    const base = batch ? batch.base[i] : products[i].price * index
    const stockRatio = batch
      ? batch.stockRatio[i]
      : p.target[i] > 0
        ? p.stock[i] / p.target[i]
        : 1
    const shortage = batch
      ? batch.shortage[i]
      : demand[i] > 0
        ? 1 - purchased / demand[i]
        : 0
    const basis = batch ? batch.basis[i] : inventoryBasis(p, i)
    const anchor = operating[i]
      ? batch
        ? batch.anchor[i]
        : operatingAnchor(base, p.productionCost![i], basis)
      : 0.45 * base + 0.55 * basis
    const pressure = batch
      ? batch.pressure[i]
      : stockPressure(stockRatio, shortage)
    let quote = quoteAt(anchor, pressure, competition, base)
    // Merchants short of a cargo bid no more than it is worth to them abroad.
    // Above that, only the town's own shortage can raise the price.
    const abroad = p.netback?.[i] ?? 0
    if (abroad > 0 && quote > abroad) {
      const kept = p.target[i] - exportStore(b, i)
      if (kept < p.target[i]) {
        const ratio = kept > 0 ? p.stock[i] / kept : 1
        const own = quoteAt(
          anchor,
          batch ? batch.ownPressure[i] : stockPressure(ratio, shortage),
          competition,
          base,
        )
        quote = Math.max(own, abroad)
      }
    }
    // Smooth scarcity only. Replace the previous freight component instead
    // of adding it again at each monthly closing.
    const exFreight = p.price[i] - (p.freight?.[i] ?? 0)
    const unit = p.stockFreight?.[i] ?? 0
    if (unit || p.freight) (p.freight ??= numericRow(products.length))[i] = unit
    p.price[i] =
      localQuote(exFreight, quote, shortage > 0.15 || stockRatio < 0.15) + unit
    // Robots already in store go to the firms waiting for them, though never
    // below cost. Holding out for more would leave them on the shelf.
    if (i === 26 && p.robotBid !== undefined && p.stock[i] > 0)
      p.price[i] = Math.min(p.price[i], Math.max(p.unitCost![i], p.robotBid))
  }
  desk.settle(b, f)
  p.welfare = needs ? clamp(served / needs, 1) : 1
}

// Also called after a joint run attributes actual production to each site.
// The recipe table is valid until the next synchronous manufacturing pass.
export function learnLocalProduction(
  b: Base,
  lines = installed(b),
  catalog = active,
) {
  const { names, items } = factoryLayout(b)
  if (!names.length) return
  const producers = factorySites(operatingSites(b))
  for (let k = 0; k < names.length; k++) {
    const i = items[k]
    if (i >= firstFactory)
      learnCluster(b, names[k], i, normal[i], catalog, lines, producers[i]?.gear)
  }
}
