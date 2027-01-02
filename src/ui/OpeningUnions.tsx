import { earthUnions, type UnionScope } from '../data/earthUnions'
import type { UnionLedger } from '../sim/unionLedger'
import { electorate, eligibleParties } from '../sim/unions'
import { unionClauses } from '../data/unionClauses'

function coverage(scope: UnionScope) {
  if (scope.kind === 'all') return '全領域'
  if (scope.kind === 'body')
    return scope.body + (scope.orbit ? '（軌道含む）' : '地表')
  return (
    scope.area +
    (scope.home ? '・加盟国本土' : '地表') +
    (scope.orbit ? '・地球軌道' : '')
  )
}

type Props = { country: string; id: string; day: number; ledger?: UnionLedger }

export function OpeningUnions({ country, id, day, ledger }: Props) {
  if (!ledger) return null
  const entries = ledger.unions.flatMap((u) => {
    const members = electorate(u, day)
    if (members.length < 2 || !members.includes(id)) return []
    const clauses = u.clauses.filter((c) =>
      eligibleParties(u, c, day).includes(id),
    )
    if (!clauses.length) return []
    const peace = clauses.find(
      (c) => unionClauses[c.name].field === '紛争予防・防衛',
    )
    return [{ u, count: members.length, clauses, peace }]
  })
  if (!entries.length) return null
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
                <td>{u.id === 'UN' ? u.name : u.id}</td>
                <td>{count}か国</td>
                <td>Lv.{u.level}</td>
                <td>
                  {clauses.some(
                    (c) =>
                      c.name === '関税撤廃' &&
                      c.scope.kind === 'all' &&
                      !c.items,
                  )
                    ? '保護品目を除く'
                    : '対象外'}
                </td>
                <td>{peace ? coverage(peace.scope) : '対象外'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        域内自由貿易の参加国同士で友好度が15以上なら、保護品目を除いて基本関税を免除します。禁輸と緊急関税は引き続き適用されます。域内平和の規約は開戦判定には未反映です。
      </p>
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
