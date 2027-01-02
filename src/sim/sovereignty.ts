import { transferCommitments } from './successionContracts'
import { inheritUnionRights } from './unionSuccession'
import { aidRow, observeAid, tryAid } from './aidStudy'
import { invalidateBases } from './baseIndex'
import { axisKeys } from '../data/values'
import { owned } from './technology'
import { clamp, record, relationKey, techs, START_DAY, YEAR } from './core'
import { refresh } from './economy'
import type { Faction, World } from './types'
import type { Accounts } from './accounts'
import { participating } from './warOrders'
import { mergeBudget } from './budget'

// A one-year exponential average of actual payments, annualized. Include
// imports and exports and ignore failed contracts, open orders and tariffs.
// The short public deal feed is truncated and cannot serve as the ledger.
export function updateBilateralTrade(w: World) {
  for (const id in w.factions) {
    const book = w.factions[id].bilateral
    if (!book) continue
    for (const other in book) {
      book[other] *= 1 - 30 / YEAR
      if (book[other] < 1e-6) delete book[other]
    }
  }
  for (const d of w.unposted ?? []) {
    if (d.seller === d.buyer || !(d.value > 0)) continue
    const a = w.factions[d.seller],
      b = w.factions[d.buyer]
    if (!a || !b || a.mergedInto || b.mergedInto) continue
    if (w.aidStudy && b.parentId) {
      const imports = aidRow(w.aidStudy, b.id).imports
      imports[a.id] = (imports[a.id] ?? 0) + d.value
    }
    const left = (a.bilateral ??= {}),
      right = (b.bilateral ??= {})
    left[b.id] = (left[b.id] ?? 0) + d.value
    right[a.id] = (right[a.id] ?? 0) + d.value
  }
}

const atWar = (w: World, id: string) =>
  w.wars.some((x) => participating(x,id))
const hasSubjects = (w: World, id: string) =>
  Object.values(w.factions).some((x) => x.overlordId === id && !x.mergedInto)
function living(w: World, id: string) {
  for (const key in w.bases) {
    const b = w.bases[key]
    if (b.ownerId === id && b.population >= 1 && b.status !== 'abandoned')
      return true
  }
  return false
}
function eligibility(w: World, a: Faction, b: Faction) {
  if (!a || !b || a.id === b.id) return '異なる2か国を選択'
  if (a.mergedInto || b.mergedInto) return '合併済みの国家'
  if (b.overlordId) return '宗主国は独立国に限る'
  if (atWar(w, a.id) || atWar(w, b.id)) return '両国の講和が必要'
  if (!living(w, a.id) || !living(w, b.id)) return '両国に居住者が必要'
  return ''
}
function mergerBlock(
  w: World,
  a: Faction,
  b: Faction,
  trust: number,
  affinity: number,
) {
  if (a.overlordId !== b.id) return '自国の属国のみ合併可能'
  if (w.day - (a.subjectSince ?? w.day) < YEAR * 10)
    return '従属期間10年以上が必要'
  if (trust < 65) return '友好度65以上が必要'
  if (affinity < 55) return '価値観の一致度55%以上が必要'
  return ''
}
export function dependency(w: World, subjectId: string, overlordId: string) {
  const a = w.factions[subjectId],
    b = w.factions[overlordId]
  const block = eligibility(w, a, b)
  if (!a || !b || a === b)
    return {
      economic: 0,
      affinity: 0,
      acceptance: 0,
      share: 0,
      exposure: 0,
      trust: 0,
      canRequest: false,
      reason: block,
      mergeReason: block,
    }
  const booked = a.bilateral?.[b.id] ?? 0
  let total = 0
  for (const key in a.bilateral) total += a.bilateral[key]
  const gdp = Math.max(1, a.accounts?.gdp ?? 0)
  const share = total > 0 ? (100 * booked) / total : 0
  const exposure = (100 * booked) / gdp
  const economic = share * Math.min(1, exposure / 5)
  const x = a.values,
    y = b.values
  let distance = 0
  for (const k of axisKeys) distance += Math.abs(x[k] - y[k])
  const affinity = 100 - distance / axisKeys.length
  const trust = w.relations[relationKey(a.id, b.id)] ?? 0
  const scale = clamp(
    Math.log2(Math.max(1, b.accounts?.gdp ?? 0) / gdp) * 3,
    12,
    -12,
  )
  const acceptance = Math.round(
    clamp(
      0.42 * economic +
        0.22 * affinity +
        0.23 * trust +
        0.3 * (50 - x.autonomy) +
        scale,
    ),
  )
  const reason =
    block ||
    (a.overlordId
      ? 'すでに属国'
      : hasSubjects(w, a.id)
        ? '属国を持つ国は従属不可'
        : economic < 40
          ? '経済依存度40%以上が必要'
          : '')
  const mergeReason = block || mergerBlock(w, a, b, trust, affinity)
  return {
    economic,
    affinity,
    acceptance,
    share,
    exposure,
    trust,
    canRequest: !reason,
    reason: reason || (acceptance < 60 ? '受諾評価60点以上が必要' : ''),
    mergeReason,
  }
}
export function canMerge(w: World, subjectId: string, overlordId: string) {
  return !dependency(w, subjectId, overlordId).mergeReason
}

function combineAccounts(a: Accounts, b: Accounts) {
  a.household = (a.household ?? 0) + (b.household ?? 0)
  if (a.residents == null || b.residents == null) delete a.residents
  else a.residents += b.residents
  for (const key of [
    'gdp',
    'real',
    'gross',
    'intermediate',
    'imports',
    'exports',
    'profit',
    'customs',
  ] as const)
    a[key] += b[key]
  for (const key of [
    'tradeOutput',
    'tradeInputs',
    'services',
    'knowledge',
  ] as const)
    if (a[key] !== undefined || b[key] !== undefined)
      a[key] = (a[key] ?? 0) + (b[key] ?? 0)
  for (const key of ['incoming', 'outgoing'] as const)
    for (let j = 0; j < b[key].length; j++)
      a[key][j] = (a[key][j] ?? 0) + b[key][j]
}

// Transfer only live claims. Historical receipts, past commanders, founding
// lineages and earlier trade totals must keep the old country identifier.
export function absorb(w: World, old: Faction, heir: Faction) {
  const inherit = (id: string) => (id === old.id ? heir.id : id)
  for (const t of techs) {
    heir.tech[t] = Math.max(heir.tech[t], old.tech[t])
    const a = heir.knowledge,
      b = old.knowledge
    if (a && b && a.count[t] < b.count[t]) {
      a.count[t] = b.count[t]
      a.levels[t] = Math.max(a.levels[t], owned(b, t))
      if (a.levels[t] > heir.tech[t]) a.proof[t] = 0
      if (heir.project === t) {
        heir.project = undefined
        heir.research = 0
      }
    }
  }
  if (old.budget) {
    if (!heir.budget) heir.budget = old.budget
    else mergeBudget(heir.budget, old.budget, w.day)
    old.budget = undefined
  }
  if (old.accounts) {
    if (!heir.accounts) heir.accounts = old.accounts
    else combineAccounts(heir.accounts, old.accounts)
    old.accounts = undefined
  }
  heir.tradeProfit = (heir.tradeProfit ?? 0) + (old.tradeProfit ?? 0)
  old.tradeProfit = undefined
  for (const id of w.activePeople) {
    const p = w.people[id]
    if (p.factionId !== old.id) continue
    p.factionId = heir.id
    heir.bonuses[p.role] = (heir.bonuses[p.role] ?? 0) + 1
  }
  old.bonuses = {}
  // Existing firms keep their own assets and founder records. Route future
  // credit and remittances through the successor, as for their home sites.
  for (const id in w.companies) {
    const firm = w.companies[id]
    if (!firm.closed && firm.country === old.id) firm.country = heir.id
  }
  invalidateBases(w)
  for (const b of Object.values(w.bases)) {
    b.ownerId = inherit(b.ownerId)
    const warrant = b.plant?.warrant
    if (warrant) warrant.owner = inherit(warrant.owner)
    if (b.merchantCredit) b.merchantCredit.owner = inherit(b.merchantCredit.owner)
    for (const h of b.parked ?? []) h.ownerId = inherit(h.ownerId)
    for (const order of b.shipOrders ?? []) {
      order.buyer = inherit(order.buyer)
      order.hull.ownerId = inherit(order.hull.ownerId)
    }
    if (b.ownerId === heir.id) refresh(b, heir)
  }
  function inheritInvoice(c: import('./commerce').Contract) {
    c.buyer = inherit(c.buyer)
    if (c.seller) c.seller = inherit(c.seller)
    if (c.relay) c.relay.owner = inherit(c.relay.owner)
  }
  // Trucks dispatched before the merger settle after it, even if the
  // shipment is lost. Their open invoices need a live account on both sides.
  for (const load of w.ground?.transit ?? []) {
    load.seller = inherit(load.seller)
    load.buyer = inherit(load.buyer)
  }
  for (const load of w.lastMile ?? []) {
    load.ownerId = inherit(load.ownerId)
    if (load.contract) inheritInvoice(load.contract)
  }
  for (const s of Object.values(w.ships)) {
    s.ownerId = inherit(s.ownerId)
    if (s.connection) s.connection.owner = inherit(s.connection.owner)
    if (s.contract) inheritInvoice(s.contract)
    for (const p of s.parcels ?? []) inheritInvoice(p.contract)
    if (s.delivery) {
      s.delivery.buyer = inherit(s.delivery.buyer)
      s.delivery.hull.ownerId = inherit(s.delivery.hull.ownerId)
    }
  }
  transferCommitments(w, old.id, heir.id)
  // A posted deal and a pending invoice can share the same object until
  // JSON round-trip. Copy the invoice rather than mutating both records.
  if (w.unposted)
    w.unposted = w.unposted.map((d) => ({
      ...d,
      seller: inherit(d.seller),
      buyer: inherit(d.buyer),
      ...(d.haulage
        ? { haulage: { ...d.haulage, owner: inherit(d.haulage.owner) } }
        : {}),
    }))
  const book = (heir.bilateral ??= {})
  delete book[old.id]
  for (const other of Object.values(w.factions)) {
    if (other.customsPartner === old.id) other.customsPartner = undefined
    if (other === old || other === heir) continue
    if (other.overlordId === old.id) other.overlordId = heir.id
    if (old.bilateral?.[other.id])
      book[other.id] = (book[other.id] ?? 0) + old.bilateral[other.id]
    const reverse = other.bilateral
    if (reverse?.[old.id]) {
      reverse[heir.id] = (reverse[heir.id] ?? 0) + reverse[old.id]
      delete reverse[old.id]
    }
  }
  old.tradeWindow = undefined
  old.duties = undefined
  old.bilateral = undefined
  old.customsPartner = undefined
  old.overlordId = undefined
  old.subjectSince = undefined
  if (old.fleet) {
    if (!heir.fleet) heir.fleet = old.fleet
    else {
      heir.fleet.hulls.push(...old.fleet.hulls)
      heir.fleet.bill += old.fleet.bill
      heir.fleet.retired += old.fleet.retired
    }
    old.fleet = undefined
  }
  old.mergedInto = heir.id
  if (old.settlementBill) {
    heir.settlementBill = (heir.settlementBill ?? 0) + old.settlementBill
    old.settlementBill = undefined
  }
  if (old.yardReceipts) {
    heir.yardReceipts = (heir.yardReceipts ?? 0) + old.yardReceipts
    old.yardReceipts = undefined
  }
  old.mergedAt = w.day
  inheritUnionRights(w, old.id, heir.id)
}

type Action = 'vassalize' | 'merge' | 'liberate'
export function changeSovereignty(
  w: World,
  kind: Action,
  subjectId: string,
  overlordId: string,
  source: 'player' | 'war' | 'ai',
) {
  const a = w.factions[subjectId],
    b = w.factions[overlordId]
  if (!a || !b || a === b || a.mergedInto || b.mergedInto) return false
  const key = relationKey(a.id, b.id)
  let text = ''
  if (kind === 'liberate') {
    if (a.overlordId !== b.id) return false
    if (w.aidStudy && a.parentId) aidRow(w.aidStudy, a.id).regained++
    a.overlordId = undefined
    a.subjectSince = undefined
    text = b.name + 'の属国だった' + a.name + 'が主権を回復'
  } else if (kind === 'merge') {
    if (!canMerge(w, a.id, b.id)) return false
    absorb(w, a, b)
    text = b.name + 'が' + a.name + 'を合併し、領土・艦隊・資産・債務を継承'
  } else {
    const forced = source === 'war'
    const evaluation = dependency(w, a.id, b.id)
    if (forced) {
      if (eligibility(w, a, b) || a.overlordId || hasSubjects(w, a.id))
        return false
    } else if (!evaluation.canRequest) return false
    if (!forced && evaluation.acceptance < 60) {
      if (source !== 'player') return false
      text =
        a.name +
        'が' +
        b.name +
        'からの属国化の要請を拒否（受諾評価' +
        evaluation.acceptance +
        '点）'
    } else {
      if (w.aidStudy && a.parentId && source !== 'player')
        aidRow(w.aidStudy, a.id)[forced ? 'forced' : 'voluntary']++
      a.overlordId = b.id
      a.subjectSince = w.day
      w.relations[key] = forced ? 12 : Math.max(65, evaluation.trust)
      text =
        a.name +
        'が' +
        b.name +
        'の属国となった（' +
        (forced
          ? '首都攻略後の講和条件'
          : '経済依存度' +
            Math.round(evaluation.economic) +
            '%・受諾評価' +
            evaluation.acceptance +
            '点') +
        '）'
    }
  }
  const manual = source === 'player'
  if (manual) w.commands.push({ kind, target: a.id, other: b.id, day: w.day })
  record(
    w,
    manual ? 'intervention' : 'diplomacy',
    text,
    [a.id, b.id],
    w.bases[a.capitalId]?.bodyId,
    manual,
  )
  return true
}

// A state without residents cannot tax, borrow or be governed. Its archive
// stays, and whatever it still owns or owes passes to one successor: the
// overlord, else the country it seceded from, else its closest friend.
function successor(w: World, f: Faction, landed: Set<string>) {
  const open = (id?: string) => {
    let x = id ? w.factions[id] : undefined
    while (x?.mergedInto) x = w.factions[x.mergedInto]
    return x && landed.has(x.id) && !atWar(w, x.id) ? x : undefined
  }
  const near = open(f.overlordId) ?? open(f.parentId)
  if (near) return near
  let best: Faction | undefined,
    trust = -Infinity
  for (const id of landed) {
    const relation = w.relations[relationKey(f.id, id)] ?? 0
    if (relation > trust && !atWar(w, id)) {
      trust = relation
      best = w.factions[id]
    }
  }
  return best
}
function dissolve(w: World, f: Faction, heir: Faction) {
  absorb(w, f, heir)
  f.extinct = true
  record(
    w,
    'diplomacy',
    f.name +
      'は住民を失って消滅し、' +
      heir.name +
      'が領有権・資産・債務を継承',
    [f.id, heir.id],
    w.bases[f.capitalId]?.bodyId,
  )
}
export function dissolveStates(w: World) {
  const landed = new Set<string>()
  for (const id in w.bases) {
    const b = w.bases[id]
    if (b.population >= 1 && b.status !== 'abandoned') landed.add(b.ownerId)
  }
  const alive = new Set(landed)
  // Settlers and evacuees under way are still its citizens. A party stranded
  // in a foreign port with no home to pay the way back is left to the heir.
  for (const id in w.ships) {
    const s = w.ships[id]
    if (s.route && s.passengers >= 1) alive.add(s.ownerId)
  }
  for (const id in w.factions) {
    const f = w.factions[id]
    if (f.mergedInto || alive.has(id) || atWar(w, id)) continue
    const heir = successor(w, f, landed)
    if (!heir) continue
    dissolve(w, f, heir)
  }
}

export function reviewSovereignty(w: World) {
  if (w.aidStudy) observeAid(w, w.aidStudy)
  if ((w.day - START_DAY) % 360) return
  const countries = Object.values(w.factions)
  for (const a of countries) {
    if (a.mergedInto || atWar(w, a.id)) continue
    if (a.overlordId) {
      const b = w.factions[a.overlordId],
        key = relationKey(a.id, b.id)
      const score = dependency(w, a.id, b.id)
      if (score.trust < -45 || !living(w, b.id)) {
        changeSovereignty(w, 'liberate', a.id, b.id, 'ai')
        continue
      }
      if (
        !score.mergeReason &&
        // A large partner or a treaty's rising trust alone cannot justify
        // giving up sovereignty. Recheck current trade and political consent.
        score.economic >= 65 &&
        score.affinity >= 75 &&
        score.acceptance >= 75 &&
        a.values.autonomy < 35
      ) {
        changeSovereignty(w, 'merge', a.id, b.id, 'ai')
        continue
      }
      // Sustained common interests can gradually overcome wartime hostility.
      w.relations[key] = clamp(
        score.trust +
          (score.affinity - a.values.autonomy + score.economic * 0.4) / 18,
        100,
        -100,
      )
      continue
    }
    let best = 59,
      partner = ''
    for (const id in a.bilateral) {
      const b = w.factions[id]
      if (
        !b ||
        b.mergedInto ||
        b.overlordId ||
        (b.accounts?.gdp ?? 0) < 1.4 * (a.accounts?.gdp ?? 0)
      )
        continue
      const score = dependency(w, a.id, id)
      if (!score.reason && score.acceptance > best) {
        best = score.acceptance
        partner = id
      }
    }
    if (partner) {
      if (!tryAid(w, a, partner, best))
        changeSovereignty(w, 'vassalize', a.id, partner, 'ai')
    } else if (w.aidStudy && a.parentId) aidRow(w.aidStudy, a.id).noChange++
  }
}
