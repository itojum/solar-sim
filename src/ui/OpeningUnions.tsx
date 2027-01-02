import { bodyNames, relationKey } from '../sim/core'
import type { World } from '../sim/types'
import { useState } from 'react'
import { Combo } from './Combo'
import { earthUnions, type UnionScope } from '../data/earthUnions'
import type { UnionLedger } from '../sim/unionLedger'
import {
  electorate,
  eligibleParties,
  tradeAgreement,
  powers,
} from '../sim/unions'
import { unionClauses } from '../data/unionClauses'

function coverage(scope: UnionScope) {
  if (scope.kind === 'all') return '全領域'
  if (scope.kind === 'body')
    return (
      (bodyNames[scope.body] ?? scope.body) +
      (scope.orbit ? '（軌道含む）' : '地表')
    )
  return (
    scope.area +
    (scope.home ? '・加盟国本土' : '地表') +
    (scope.orbit ? '・地球軌道' : '')
  )
}

type Props = {
  country: string
  id: string
  day: number
  suspended?: Record<string, number>
  ledger?: UnionLedger
  treaties?: World['treaties']
  factions?: World['factions']
}

export function OpeningUnions({
  country,
  id,
  day,
  ledger,
  suspended,
  factions,
  treaties,
}: Props) {
  const [choice, setChoice] = useState('')
  if (!ledger) return null
  const agreements = [...ledger.unions]
  if (treaties)
    for (const key in treaties) {
      const treaty = treaties[key]
      if (!treaty.level || !treaty.sides[id]) continue
      const agreement = tradeAgreement(key, treaty)
      if (agreement) agreements.push(agreement)
    }
  const entries = agreements.flatMap((u) => {
    const members = electorate(u, day)
    if (members.length < 2 || !members.includes(id)) return []
    const clauses = u.clauses.filter((c) =>
      eligibleParties(u, c, day).includes(id),
    )

    const peace = clauses.find(
      (c) =>
        unionClauses[c.name].field === '紛争予防・防衛' || c.name === '停戦',
    )
    return [{ u, count: members.length, clauses, peace }]
  })
  if (!entries.length) return null
  const selected = entries.find((e) => e.u.id === choice)?.u ?? entries[0].u
  const label = (u: typeof selected) =>
    u.id.startsWith('truce-') || u.id.startsWith('trade-')
      ? u.name +
        '・' +
        u.members
          .filter((m) => m.country !== id)
          .map((m) => factions?.[m.country]?.name ?? m.country)
          .join('・')
      : u.id === 'UN'
        ? u.name
        : u.id
  return (
    <section className="ctBox">
      <h3>加盟中の国家連合・経済協定</h3>
      <div className="an-scroll">
        <table>
          <thead>
            <tr>
              <th>組織</th>
              <th>加盟国</th>
              <th>段階</th>
              <th>域内自由貿易</th>
              <th>域内平和の規約範囲</th>
            </tr>
          </thead>
          <tbody>
            {entries.map(({ u, count, clauses, peace }) => (
              <tr key={u.id}>
                <td>{label(u)}</td>
                <td>{count}か国</td>
                <td>Lv.{u.level}</td>
                <td>
                  {clauses.some(
                    (c) => c.name === '関税撤廃' && c.scope.kind === 'all',
                  )
                    ? u.id.startsWith('trade-') && u.level === 3
                      ? '全品目'
                      : '保護品目を除く'
                    : '対象外'}
                </td>
                <td>{peace ? coverage(peace.scope) : '対象外'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        域内自由貿易の参加国同士で友好度が15以上なら、保護品目を除いて基本関税を免除します。禁輸と緊急関税は引き続き適用されます。停戦・不可侵・調停は遠征先の範囲で照合します。
      </p>
      <h3>条項と適用範囲</h3>
      <Combo
        aria-label="条項を確認する協定"
        value={selected.id}
        onChange={(e) => setChoice(e.target.value)}
      >
        {entries.map(({ u }) => (
          <option key={u.id} value={u.id}>
            {label(u)}
          </option>
        ))}
      </Combo>
      <div className="an-scroll">
        <table>
          <thead>
            <tr>
              <th>分野</th>
              <th>条項</th>
              <th>必要段階</th>
              <th>適用範囲</th>
              <th>自国の批准・期限</th>
              <th>効力・制限</th>
            </tr>
          </thead>
          <tbody>
            {selected.clauses.map((c, i) => {
              const detail = unionClauses[c.name]
              const parties = eligibleParties(selected, c, day)
              const mandate = powers[c.name]
              const conflicts = mandate
                ? entries
                    .filter(
                      ({ u, clauses }) =>
                        u !== selected &&
                        clauses.some((term) => powers[term.name] === mandate),
                    )
                    .map(({ u }) => label(u))
                : []
              const stops =
                c.name === '関税撤廃' || c.name === '品目別関税軽減'
                  ? parties
                      .filter(
                        (other) =>
                          other !== id &&
                          (suspended?.[relationKey(id, other)] ?? 0) > day,
                      )
                      .map((other) => factions?.[other]?.name ?? other)
                  : []
              const notes: string[] = []
              if (mandate) notes.push(mandate + 'を委譲')
              if (conflicts.length)
                notes.push('権限競合　' + conflicts.join('・'))
              if (stops.length)
                notes.push('制裁による優遇停止　' + stops.join('・'))
              const targets = c.targets
                ?.map((x) => factions?.[x]?.name ?? x)
                .join('・')
              if (targets) {
                if (c.counter || c.name === '対象国と戦域を限る共同参戦')
                  notes.push('対抗対象　' + targets)
                else if (c.name === '独立・中立保証')
                  notes.push(
                    (c.defence?.guarantee ?? c.name) + 'の対象　' + targets,
                  )
                else if (c.name === '参戦理由を指定した同盟国援助')
                  notes.push('援助対象　' + targets)
              }
              if (c.defence?.intervention)
                notes.push('第三国の参戦後に介入を審議')
              else if (c.defence?.causes?.length)
                notes.push('援助の発動理由　' + c.defence.causes.join('・'))
              if (c.defence?.offensive) notes.push('開戦側への援助も審議')
              if (
                [
                  '緊急供給',
                  '最低購入量',
                  '救援物資の共同備蓄',
                  '事業単位の費用分担',
                  '会計報告',
                  '案件別の共同出資',
                ].includes(c.name)
              )
                notes.push('協議のみ・自動移転なし')
              const status =
                day < c.since
                  ? '発効前'
                  : c.until !== undefined && day >= c.until
                    ? '満了'
                    : !c.ratified.includes(id)
                      ? '未批准'
                      : selected.level < detail.level
                        ? '段階不足'
                        : !eligibleParties(selected, c, day).includes(id)
                          ? '批准不足'
                          : c.until === undefined
                            ? '批准済み'
                            : 'あと' + Math.ceil(c.until - day) + '日'
              return (
                <tr key={i}>
                  <td>{detail.field}</td>
                  <td>{c.name}</td>
                  <td>Lv.{detail.level}</td>
                  <td>{coverage(c.scope)}</td>
                  <td>{status}</td>
                  <td>
                    {parties.includes(id)
                      ? notes.join('／') || '発効中'
                      : '対象外'}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p>
        共通対外税率は批准国の基本税率の平均です。禁輸・輸出規制と緊急関税は別に適用します。
      </p>
      {ledger.mediations
        ?.filter(
          (m) => m.until > day && (m.attacker === id || m.defender === id),
        )
        .map((m) => (
          <p key={[m.attacker, m.target, m.union, m.days].join('-')}>
            {m.union}の調停中（{factions?.[m.attacker]?.name ?? m.attacker} →{' '}
            {factions?.[m.defender]?.name ?? m.defender}、残り
            {Math.ceil(m.until - day)}日）
          </p>
        ))}
      {earthUnions
        .filter(
          (u) =>
            u.candidates?.includes(country) &&
            !entries.some((e) => e.u.id === u.id),
        )
        .map((u) => (
          <p key={u.id}>
            {u.homeRequirement}に本国があるため、{u.id}
            への申請資格があります。現在は未加盟です。
          </p>
        ))}
    </section>
  )
}
