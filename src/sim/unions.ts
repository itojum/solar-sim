import type { Treaty } from './treaties'
import {
  earthUnions,
  type UnionCharter,
  type UnionScope,
} from '../data/earthUnions'
import type { EarthArea } from '../data/earthCountries'
import { unionClauses, type ClauseName } from '../data/unionClauses'

type Term = { since: number; until?: number }
type Member = Term & { country: string }
export type UnionClause = Term & {
  counter?: string
  name: ClauseName
  scope: UnionScope
  required: boolean
  ratified: string[]
  targets?: string[]
  defence?: {
    guarantee?: '独立保証' | '中立保証'
    causes?: (
      | '独立保証'
      | '中立保証'
      | '限定防衛'
      | '広域防衛'
      | '同盟援助'
      | '第三国介入'
    )[]
    intervention?: boolean
    offensive?: boolean
  }
  items?: Record<string, { protected: number[]; preferred: number[] }>
}

export interface Union extends UnionCharter {
  members: Member[]
  clauses: UnionClause[]
}

// 連合も加盟者も可変なので、初期データや別世界の配列を共有しない。
// 期間は世界の日数。開始日を含み、満了日は含まない。
export function createEarthUnions(
  countryIds: ReadonlyMap<string, string>,
  since: number,
): Union[] {
  const result: Union[] = []
  for (const {
    countries,
    global,
    peace,
    candidates: _candidates,
    ...charter
  } of earthUnions) {
    const ids = countries.flatMap((code) => {
      const id = countryIds.get(code)
      return id === undefined ? [] : [id]
    })
    if (ids.length < 2) continue
    const clause = (name: ClauseName, scope: UnionScope): UnionClause => ({
      name,
      scope: { ...scope },
      required: true,
      ratified: [...ids],
      since,
    })
    result.push({
      ...charter,
      admission: [...charter.admission],
      members: ids.map((country) => ({ country, since })),
      clauses: [
        ...global.map((name) => clause(name, { kind: 'all' })),
        ...(peace
          ? peace.clauses.map((name) => clause(name, peace.scope))
          : []),
      ],
    })
  }
  return result
}

function active(term: Term, day: number) {
  return term.since <= day && (term.until === undefined || day < term.until)
}
export function electorate(union: Union, day: number) {
  return union.members.filter((m) => active(m, day)).map((m) => m.country)
}

export type Location = {
  body: string
  orbit: boolean
  area?: EarthArea
  memberHomeland?: boolean
}

export function covers(scope: UnionScope, site: Location) {
  if (scope.kind === 'all') return true
  if (scope.kind === 'body')
    return scope.body === site.body && (!site.orbit || scope.orbit)
  if (site.body !== 'earth') return false
  if (site.orbit) return !!scope.orbit
  return scope.area === site.area || !!(scope.home && site.memberHomeland)
}

// 批准は条項ごと。任意条項を締結しない国には義務も便益も生じない。
function ratifiedBy(union: Union, clause: UnionClause, members: string[]) {
  if (union.level < unionClauses[clause.name].level) return []
  if (
    clause.name === '対象国と戦域を限る共同参戦' &&
    (!clause.targets?.length ||
      clause.targets.includes('*') ||
      clause.scope.kind === 'all')
  )
    return []
  const ratified = new Set(clause.ratified)
  const parties = members.filter((id) => ratified.has(id))
  if (
    parties.length < 2 ||
    (clause.required && parties.length !== members.length)
  )
    return []
  return parties
}

export function eligibleParties(
  union: Union,
  clause: UnionClause,
  day: number,
) {
  return active(clause, day)
    ? ratifiedBy(union, clause, electorate(union, day))
    : []
}

export function applicableClauses(
  union: Union,
  day: number,
  first: string,
  second: string,
  site: Location,
) {
  if (first === second) return []
  const members = electorate(union, day)
  if (!members.includes(first) || !members.includes(second)) return []
  return union.clauses.filter((clause) => {
    if (!active(clause, day) || !covers(clause.scope, site)) return false
    const parties = ratifiedBy(union, clause, members)
    return parties.includes(first) && parties.includes(second)
  })
}

export const powers: Partial<Record<ClauseName, string>> = {
  共通対外税率: '対外通商',
  通商代表委任: '対外通商',
  統合司令部: '指揮権',
  課税権: '課税権',
}

// 発効日の台帳を検査。期限切れや将来発効の委譲は現時点の権限に含めない。
export function validateUnions(unions: Union[], day: number) {
  const ids = new Set<string>()
  const delegated = new Map<string, string>()
  for (const union of unions) {
    if (ids.has(union.id)) throw new Error('連合IDの重複 ' + union.id)
    ids.add(union.id)
    const members = electorate(union, day)
    if (members.length !== new Set(members).size)
      throw new Error('加盟の重複 ' + union.id)
    // 最後の相手国が離脱した協定も履歴として読めるようにする。
    if (members.length < 2) continue
    for (const clause of union.clauses) {
      if (!active(clause, day)) continue
      const parties = ratifiedBy(union, clause, members)
      if (
        !parties.length ||
        new Set(clause.ratified).size !== clause.ratified.length ||
        clause.ratified.some(
          (id) => !union.members.some((m) => m.country === id),
        )
      ) {
        throw new Error(
          union.id + ' 条項の段階・対象・批准を確認 ' + clause.name,
        )
      }
      const power = powers[clause.name]
      if (!power) continue
      for (const id of parties) {
        const key = power + ':' + id
        const existing = delegated.get(key)
        if (existing && existing !== union.id)
          throw new Error('委譲先の競合 ' + key)
        delegated.set(key, union.id)
      }
    }
  }
}

export interface Application {
  country: string
  homelands: EarthArea[]
  approvedDiplomacy: boolean
  affordable: boolean
  accepted: ClauseName[]
  votes: string[]
  trade?: { embargo: boolean; turnover: number; netGain: number }
  adoptsCustomsRules?: boolean
}

// 既存の加盟・委譲は変更せず、審査結果と可決時の新規約を返す。
export function assessAdmission(
  unions: Union[],
  id: string,
  day: number,
  request: Application,
) {
  const union = unions.find((u) => u.id === id)
  if (!union) throw new Error('不明な連合 ' + id)
  const voters = electorate(union, day)
  const yes = voters.filter((voter) => request.votes.includes(voter)).length
  const unanimous = union.admission.some((rule) => rule !== '協力')
  const required = unanimous
    ? voters.length
    : Math.ceil((voters.length * 2) / 3)
  const reasons: string[] = []
  if (union.level === 6 || voters.length < 2) reasons.push('加盟受付終了')
  if (voters.includes(request.country)) reasons.push('加盟済み')
  if (union.clauses.some(c=>c.counter && active(c,day) && c.required && c.targets?.includes(request.country)))
    reasons.push('自国が対抗条項の対象')
  if (
    union.homeRequirement &&
    !request.homelands.includes(union.homeRequirement)
  )
    reasons.push('本国地域が対象外')
  if (!request.approvedDiplomacy)
    reasons.push('外交権または代表機関の承認が必要')
  if (!request.affordable) reasons.push('拠出能力不足')
  const mandatory = union.clauses.filter((c) => c.required && active(c, day))
  for (const c of mandatory)
    if (!request.accepted.includes(c.name)) reasons.push('未批准 ' + c.name)
  if (union.admission.includes('貿易')) {
    const trade = request.trade
    if (!trade || trade.embargo || !(trade.turnover > 0 && trade.netGain > 0))
      reasons.push('禁輸解除・取引実績・純益が必要')
  }
  if (union.admission.includes('関税同盟') && !request.adoptsCustomsRules)
    reasons.push('共通制度の採用計画が必要')
  if (yes < required) reasons.push('賛成票不足')
  const result = { yes, required, reasons }
  if (reasons.length) return { ...result, admitted: undefined }
  const admitted: Union = {
    ...union,
    members: [...union.members, { country: request.country, since: day }],
    clauses: union.clauses.map((c) =>
      mandatory.includes(c) && !c.ratified.includes(request.country)
        ? { ...c, ratified: [...c.ratified, request.country] }
        : c,
    ),
  }
  validateUnions(unions, day)
  try {
    validateUnions(
      unions.map((u) => (u === union ? admitted : u)),
      day,
    )
  } catch (e) {
    if (!(e instanceof Error)) throw e
    reasons.push(e.message)
    return { ...result, admitted: undefined }
  }
  return { ...result, admitted }
}

// 既存の協定の発効日と輸入国別の例外品目を変換する。交渉履歴は元の台帳に残す。
export function bilateralUnion(
  id: string,
  first: string,
  second: string,
  treaty: Treaty,
): Union | undefined {
  const level = treaty.level
  if (level !== 1 && level !== 2 && level !== 3) return
  const ids = [first, second]
  const items = Object.fromEntries(
    ids.map((country) => {
      const side = treaty.sides[country]
      return [
        country,
        {
          protected: level === 3 ? [] : [...side.protected],
          preferred: [...side.preferred],
        },
      ]
    }),
  )
  const since = treaty.since
  const names: ClauseName[] =
    level === 1
      ? ['品目別関税軽減']
      : level === 2
        ? ['関税撤廃']
        : ['関税撤廃', '共通対外税率']
  return {
    id,
    name: ['', '優遇貿易協定', '自由貿易協定', '関税同盟'][level],
    level,
    admission: [level === 3 ? '関税同盟' : '貿易'],
    members: ids.map((country) => ({ country, since })),
    clauses: names.map((name) => ({
      name,
      required: true,
      since,
      ratified: [...ids],
      scope: { kind: 'all' },
      items,
    })),
  }
}

// 90日ごとの再交渉は Treaty を丸ごと置換する。保存する正本は一つにし、
// 復元後の最初の照会で当事国ごとの例外品目を再構築する。
const bilateralViews = new WeakMap<Treaty, { key: string; union: Union }>()
export function tradeAgreement(key: string, treaty: Treaty) {
  if (!treaty.level) return
  const cached = bilateralViews.get(treaty)
  if (
    cached?.key === key &&
    cached.union.level === treaty.level &&
    cached.union.members[0].since === treaty.since
  )
    return cached.union
  const [a, b] = key.split('|')
  if (!treaty.sides[a] || !treaty.sides[b]) return
  const union = bilateralUnion('trade-' + key, a, b, treaty)
  if (union) bilateralViews.set(treaty, { key, union })
  return union
}

export function clauseFactor(
  c: UnionClause,
  buyer: string,
  item: number,
  protectedItem: boolean,
) {
  const side = c.items?.[buyer]
  if (
    c.name === '関税撤廃' &&
    !(side?.protected.includes(item) ?? protectedItem)
  )
    return 0
  if (c.name === '品目別関税軽減' && side?.preferred.includes(item)) return 0.5
  return 1
}

// 取引前に売買国・適用域ごとに一度だけ集計。協定変更・満了時には再作成する。
// 審査済みの禁輸・制裁や緊急関税の処理は既存の通商側が担当する。
export function tradeConcessions(
  agreements: Union[],
  day: number,
  seller: string,
  buyer: string,
  site: Location,
) {
  const clauses = agreements
    .flatMap((union) => applicableClauses(union, day, seller, buyer, site))
    .filter((c) => c.name === '関税撤廃' || c.name === '品目別関税軽減')
  return (item: number, protectedItem: boolean) => {
    let factor = 1
    for (const c of clauses) {
      factor = Math.min(factor, clauseFactor(c, buyer, item, protectedItem))
      if (!factor) break
    }
    return factor
  }
}
