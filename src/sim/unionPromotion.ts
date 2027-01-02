import type { UnionLevel } from '../data/unionClauses'
import { YEAR } from './core'
import { electorate, validateUnions, type Union } from './unions'

type Ballot = '賛成' | '離脱' | '修正要求'

export interface PromotionMotion {
  unionId: string
  day: number
  // 発議時の加盟国に対する合計100の影響力。丸める前の値を受け取る。
  influence: ReadonlyMap<string, number>
  // 賛成は国内支持の過半数と権限の批准を確認した票だけ。
  ballots: ReadonlyMap<string, Ballot>
  retryAfter?: number
}

type Review = {
  distanceAllowed: boolean
  conditionsMet: boolean
  settlementFunded: boolean
  delegationAllowed: boolean
  ratified: readonly string[]
}

// 同日の採決と発効。離脱予約や権限の返還は全検査に合格した場合のみ反映する。
// 残留国での再検査には発議前の継続期間と抽選結果を引き継ぐ。
export function resolvePromotion(
  unions: Union[],
  motion: PromotionMotion,
  review: (remaining: readonly string[], nextLevel: UnionLevel) => Review,
) {
  const { day, unionId, influence, ballots } = motion
  const current = unions.find((u) => u.id === unionId)
  if (!current) throw new Error('不明な連合')
  if (current.level >= 6 || day < (motion.retryAfter ?? -Infinity))
    throw new Error('発議できない段階または日付')
  const members = electorate(current, day)
  if (
    members.length < 2 ||
    !current.clauses.some(
      (c) =>
        c.required &&
        c.since <= day &&
        c.until === undefined &&
        c.name !== '停戦',
    )
  )
    throw new Error('恒久的な協力条項が必要')
  validateUnions(unions, day)
  const nextLevel = (current.level + 1) as UnionLevel
  const staying: string[] = [],
    leaving: string[] = []
  let total = 0,
    opposition = 0,
    amend = false
  for (const id of members) {
    const weight = influence.get(id)
    const ballot = ballots.get(id)
    if (
      weight === undefined ||
      !Number.isFinite(weight) ||
      weight < 0 ||
      !ballot
    )
      throw new Error('投票または影響力が不正 ' + id)
    total += weight
    if (ballot === '賛成') staying.push(id)
    else {
      opposition += weight
      if (ballot === '離脱') leaving.push(id)
      else amend = true
    }
  }
  if (Math.abs(total - 100) > 1e-8)
    throw new Error('影響力の合計が100ではありません')
  const reject = (reason: string) => ({
    approved: false,
    reason,
    unions,
    opposition,
    withdrawn: [] as string[],
    progress: 0,
    retryAfter: day + Math.ceil(YEAR * (nextLevel === 6 ? 10 : 3)),
  })
  if (opposition >= 30) return reject('反対の影響力が30以上')
  if (staying.length < 2 || staying.length * 3 < members.length * 2)
    return reject('賛成国数不足')
  if (amend) return reject('修正協議')
  const checks = review([...staying], nextLevel)
  if (
    !checks.distanceAllowed ||
    !checks.conditionsMet ||
    !checks.settlementFunded ||
    !checks.delegationAllowed ||
    !staying.every((id) => checks.ratified.includes(id))
  )
    return reject('残留国の再審査不成立')

  const exiting = new Set(leaving)
  const revised: Union = {
    ...current,
    level: nextLevel,
    members: current.members.map((m) =>
      exiting.has(m.country) &&
      m.since <= day &&
      (m.until === undefined || day < m.until)
        ? { ...m, until: day }
        : m,
    ),
    // 有効な加盟と批准の積が条項の参加国。残る国の発効日や履行期間を保つ。
    // 参加者が2か国未満になった任意条項だけが離脱と同時に満了する。
    clauses: current.clauses.map((c) => {
      if (
        c.since > day ||
        (c.until !== undefined && day >= c.until) ||
        !c.ratified.some((id) => exiting.has(id))
      )
        return c
      return c.ratified.filter((id) => staying.includes(id)).length >= 2
        ? c
        : { ...c, until: day }
    }),
  }
  const updated = unions.map((u) => (u === current ? revised : u))
  validateUnions(updated, day)
  return {
    approved: true,
    reason: '可決',
    unions: updated,
    opposition,
    withdrawn: leaving,
    progress: 0,
    retryAfter: undefined,
  }
}
