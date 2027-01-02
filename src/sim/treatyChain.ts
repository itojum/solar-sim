import { covers, eligibleParties, type Location, type Union } from './unions'

type Side = '開戦側' | '防衛側'
type Reason =
  '独立保証' | '中立保証' | '限定防衛' | '広域防衛' | '同盟援助' | '第三国介入'
type Entry = {
  id: string
  country: string
  side: Side
  day: number
  parent: string
  clause: string
  reason: Reason | '中立侵害'
  theatre: string
}
export interface ChainState {
  warId: string
  attacker: string
  defender: string
  entries: Entry[]
  processed: string[]
  held: string[]
}
export interface Trigger {
  id: string
  day: number
  theatre: string
  site: Location
  actor: string
  victim: string
  kind: '先制攻撃' | '中立侵害' | '通行拒否'
}

// 条項に付随する一方向の招集条件と今回の審議結果。権限は原条項から確認する。
export interface Commitment {
  id: string
  union: Union
  clauseIndex: number
  protected: string
  respondent: string
  reason: Reason
  // 同盟援助では保護国の参戦理由をあらかじめ限定する。
  causes?: Reason[]
  hearing?: {
    requested: boolean
    influence: ReadonlyMap<string, number>
    yes: readonly string[]
  }
  offensiveApproved?: boolean
}

type Cause = {
  id: string
  country: string
  side: Side
  reason: Reason | Trigger['kind']
}

function approved(c: Commitment, parties: string[]) {
  if (!c.hearing) return c.reason !== '広域防衛'
  if (!c.hearing.requested) return false
  let support = 0,
    total = 0
  for (const [id, weight] of c.hearing.influence) {
    if (!parties.includes(id) || !Number.isFinite(weight) || weight < 0)
      return false
    total += weight
    if (c.hearing.yes.includes(id)) support += weight
  }
  return total > 0 && support * 3 >= total * 2
}

function respond(
  c: Commitment,
  cause: Cause,
  trigger: Trigger,
  sides: Map<string, Side>,
) {
  if (c.reason !== '第三国介入' && cause.country !== c.protected) return
  const clause = c.union.clauses[c.clauseIndex]
  if (
    !clause ||
    !covers(clause.scope, trigger.site) ||
    c.protected === c.respondent
  )
    return
  const parties = eligibleParties(c.union, clause, trigger.day)
  if (
    !parties.includes(c.protected) ||
    !parties.includes(c.respondent) ||
    !approved(c, parties)
  )
    return
  const side = sides.get(c.protected)
  if (!side || (side === '開戦側' && !c.offensiveApproved)) return
  if (c.reason === '第三国介入') {
    if (
      cause.reason === '先制攻撃' ||
      cause.reason === '中立侵害' ||
      cause.reason === '通行拒否' ||
      cause.side === side ||
      clause.name !== '参戦理由を指定した同盟国援助' ||
      !c.hearing?.requested
    )
      return
    return side
  }
  switch (c.reason) {
    case '独立保証':
    case '中立保証':
      if (
        clause.name === '独立・中立保証' &&
        clause.targets?.includes(c.protected) &&
        cause.reason === (c.reason === '独立保証' ? '先制攻撃' : '中立侵害')
      )
        return side
      break
    case '限定防衛':
      if (
        clause.name === '対象国と戦域を限る共同参戦' &&
        cause.reason === '先制攻撃' &&
        clause.targets?.includes(trigger.actor)
      )
        return side
      break
    case '広域防衛':
      if (
        clause.name === '相手を限定しない共同防衛審議' &&
        cause.reason === '先制攻撃'
      )
        return side
      break
    case '同盟援助':
      if (
        clause.name === '参戦理由を指定した同盟国援助' &&
        c.causes?.some((r) => r === cause.reason)
      )
        return side
  }
}

const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

// 1事件を入力し、同じ戦争に加わる国を幅優先で確定する。艦隊は移動しない。
// 一つの波をまとめてから陣営を確定し、条約の入力順による先取りを防ぐ。
export function resolveTreatyChain(
  state: ChainState,
  trigger: Trigger,
  commitments: readonly Commitment[],
): ChainState {
  if (trigger.kind === '通行拒否' || state.processed.includes(trigger.id))
    return state
  if (trigger.kind === '先制攻撃' && state.processed.length) return state
  const sides = new Map<string, Side>([
    [state.attacker, '開戦側'],
    [state.defender, '防衛側'],
  ])
  for (const e of state.entries) sides.set(e.country, e.side)
  const actor = sides.get(trigger.actor)
  if (!actor) throw new Error('未参戦国による事件')
  const victim = actor === '開戦側' ? '防衛側' : '開戦側'
  if (
    trigger.kind === '先制攻撃' &&
    (trigger.victim !== state.defender || trigger.actor !== state.attacker)
  )
    throw new Error('開戦当事国の不一致')
  if (trigger.kind === '中立侵害' && sides.has(trigger.victim))
    throw new Error('中立国ではありません')
  const entries = [...state.entries]
  const held = new Set(state.held)
  let root = trigger.id
  if (trigger.kind === '中立侵害') {
    sides.set(trigger.victim, victim)
    held.delete(trigger.victim)
    root = JSON.stringify([state.warId, trigger.id, 'neutral', trigger.victim])
    entries.push({
      id: root,
      country: trigger.victim,
      side: victim,
      day: trigger.day,
      parent: trigger.id,
      clause: '',
      reason: '中立侵害',
      theatre: trigger.theatre,
    })
  }
  const rules = [...commitments].sort(
    (a, b) => order(a.id, b.id) || order(a.respondent, b.respondent),
  )
  let wave: Cause[] = [
    {
      id: root,
      country: trigger.victim,
      side: victim,
      reason: trigger.kind,
    },
  ]
  while (wave.length) {
    const calls = new Map<string, Entry>()
    for (const cause of wave)
      for (const c of rules) {
        if (sides.has(c.respondent) || held.has(c.respondent)) continue
        const side = respond(c, cause, trigger, sides)
        if (!side) continue
        const prior = calls.get(c.respondent)
        if (prior && prior.side !== side) {
          calls.delete(c.respondent)
          held.add(c.respondent)
        } else if (
          !prior ||
          (prior.reason === '広域防衛' && c.reason === '限定防衛')
        ) {
          calls.set(c.respondent, {
            id: JSON.stringify([state.warId, trigger.id, c.id, c.respondent]),
            country: c.respondent,
            day: trigger.day,
            clause: c.id,
            reason: c.reason,
            side,
            parent: cause.id,
            theatre: trigger.theatre,
          })
        }
      }
    wave = []
    for (const entry of calls.values()) {
      sides.set(entry.country, entry.side)
      entries.push(entry)
      wave.push({
        id: entry.id,
        country: entry.country,
        side: entry.side,
        reason: entry.reason,
      })
    }
  }
  return {
    ...state,
    entries,
    processed: [...state.processed, trigger.id],
    held: [...held],
  }
}
