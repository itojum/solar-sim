import { agreedPrice, agreement } from '../sim/agreements'
import { handlingRoom } from '../sim/lines'
import { canExport } from '../sim/stability'
import { tariff } from '../sim/tariff'
import {
  processRecipe,
  productionRestriction,
  products,
  domestic,
} from '../sim/products'
import {
  open,
  stock,
  shortage,
  surplus,
  bidPrice,
  askPrice,
  localFreight,
  type Port,
} from '../sim/portQuotes'
import type { World, Base } from '../sim/types'
import { resources } from '../sim/core'
import { creditAmount as format } from './credits'

function production(w: World, b: Port, i: number) {
  const p = b.plant
  const restriction = productionRestriction(b, w.factions[b.ownerId], i)
  if (restriction) return restriction
  if (p.made[i] > 0) return '生産実績あり'
  if (p.halted?.[i]) return '採算・稼働条件で生産停止'
  if (stock(b, i) >= p.target[i] && !p.plan?.[i]) return '目標在庫を確保'
  const missing = processRecipe(b, i)
    .filter(([j]) => stock(b, j) <= 0)
    .map(([j]) => products[j].name)
  if (missing.length) return missing.join('・') + 'の在庫なし'
  if (!p.plan?.[i]) return '生産計画なし'
  return p.available?.[i] === 0 ? '実効生産能力なし' : '生産実績なし'
}

// Use the live order book rather than pretending to know which bid failed
// in a prior period. Never reserve cargo or solve trajectories in the UI.
function sourcing(w: World, b: Port, i: number) {
  if (b.blockade) return '封鎖中'
  if (b.status === 'evacuating') return '避難中'
  let pending = 0
  for (const id in w.ships) {
    const s = w.ships[id]
    if (s.kind !== 'cargo' || s.travel || s.delivery) continue
    for (const p of s.parcels ?? [])
      if ((p.stop?.targetId ?? s.targetId) === b.id && p.contract.item === i)
        pending += p.contract.quantity
    if (s.targetId !== b.id) continue
    pending +=
      i < 5
        ? s.cargo[resources[i]]
        : s.contract?.item === i
          ? s.contract.quantity
          : 0
  }
  if (pending > 0) return format(pending) + ' 単位を輸送中'
  if (b.kind === 'station') return '軌道ステーションは通常の取引対象外'
  if (shortage(b, i) <= 0) return '在庫が補充水準以上'
  const bid = bidPrice(b, i)
  let offers = 0,
    possible = 0,
    full = false
  for (const id in w.bases) {
    const a = w.bases[id]
    if (a === b || !open(a) || !canExport(w, a) || !(surplus(a, i) > 0))
      continue
    if (a.bodyId !== b.bodyId && i < 5) continue
    offers++
    const tax = tariff(w, a.ownerId, b.ownerId, i)
    if (!Number.isFinite(tax)) continue
    possible++
    const ask = askPrice(a, i),
      net = bid / (1 + tax)
    if (ask >= net) continue
    const terms = agreement(w, a, b, i)
    if (a.bodyId === b.bodyId) {
      if (!agreedPrice(terms, ask + localFreight(a, b, i, ask), net)) continue
      return terms ? '供給契約あり・' + terms.reason : '同一天体に調達候補あり'
    }
    if (handlingRoom(w, a) <= 0 || handlingRoom(w, b) <= 0) {
      full = true
      continue
    }
    return '他天体に候補あり・船と往復採算の確保が必要'
  }
  if (full) return '港の荷役枠が不足'
  const local = i < 5 ? '同一天体で' : ''
  return (
    local +
    (!offers
      ? '供給可能な余剰なし'
      : !possible
        ? '禁輸で仕入れ不可'
        : '仕入値・関税・運賃で採算が合わない')
  )
}

function impact(i: number) {
  if (i === 20)
    return '肥料は共通投入材です。宇宙農業では調達の充足率に応じて次期の収穫量が最大38%減ります。'
  if (i === 0 || i === 2 || i === 3)
    return '不足が続くと生活必需品の充足度が下がります。'
  if (domestic[i])
    return '家計の購入が制限され、生活物資の充足度が下がり得ます。'
  const outputs = products
    .filter((p) => p.recipe.some(([j]) => i === j))
    .map((p) => p.name)
  if (outputs.length)
    return (
      outputs.slice(0, 3).join('・') + 'などの生産が原料不足で制限され得ます。'
    )
  if (i >= 34 && i <= 36) return '部品が揃うまで造船を開始できません。'
  return '不足分は在庫から支出できません。'
}
export function supplyStatus(w: World, b: Base, i: number) {
  if (!b.plant || b.status === 'abandoned') return
  const port = b as Port,
    p = port.plant
  const held = stock(port, i),
    usage = p.used[i]
  const forecast = p.forecast?.[i] ?? 0
  const days = usage > 0 ? (30 * held) / usage : undefined
  const horizon = forecast > 0 ? (30 * held) / forecast : undefined
  const short = horizon != null && horizon < 30
  const slow = days != null && days >= 3650
  const label = short
    ? held
      ? '在庫薄'
      : '在庫なし'
    : slow
      ? '消費が少量'
      : held
        ? '在庫あり'
        : ''
  return {
    label,
    short,
    slow,
    horizon,
    days,
    production: production(w, port, i),
    sourcing: sourcing(w, port, i),
    impact: impact(i),
  }
}
