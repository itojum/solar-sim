import { earthUnions, type UnionScope } from '../data/earthUnions'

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

// 開始時点だけを示す。現在有効な二国間の通商関係とは区別する。
export function OpeningUnions({ country }: { country: string }) {
  const entries = earthUnions.filter((u) => u.countries.includes(country))
  if (!entries.length) return null
  return (
    <section className="ctBox">
      <h3>開始時の国家連合・経済協定</h3>
      <div className="an-scroll">
        <table>
          <thead>
            <tr>
              <th>組織</th>
              <th>加盟国</th>
              <th>段階</th>
              <th>主な条項</th>
              <th>域内平和の適用範囲</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((u) => (
              <tr key={u.id}>
                <td>{u.id === 'UN' ? u.name : u.id}</td>
                <td>{u.countries.length}か国</td>
                <td>Lv.{u.level}</td>
                <td>{u.global.join('、')}</td>
                <td>{u.peace ? coverage(u.peace.scope) : '対象外'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        初期設定の参考情報です。これらの条項は現在の関税や開戦の判定には使われません。
      </p>
      {earthUnions
        .filter((u) => u.candidates?.includes(country))
        .map((u) => (
          <p key={u.id}>
            {u.homeRequirement}に本国があるため、{u.id}
            への申請資格があります。開始時点では未加盟です。
          </p>
        ))}
    </section>
  )
}
