import { initialCultures } from '../data/cultures'
import { bodyNames } from '../sim/core'
import { calendarYear } from '../sim/movementHistory'
import type { Base, World } from '../sim/types'

export function CultureHistory({ w, bases }: { w: World; bases: Base[] }) {
  const scores = new Map<string, number>()
  let residents = 0
  for (const b of bases) {
    if (b.status === 'abandoned' || !b.cultures?.total) continue
    residents += b.cultures.total
    for (const [key, value] of Object.entries(b.cultures.ties ?? {}))
      scores.set(key, (scores.get(key) ?? 0) + value * b.cultures.total)
  }
  const nodes = w.culturalEvolution?.nodes ?? []
  const names = new Map(
    [...initialCultures, ...nodes].map((c) => [c.id, c.name]),
  )
  const relevant = nodes.filter(
    (n) =>
      n.reason !== 'regional' &&
      bases.some((b) => b.id === n.origin || b.cultures?.people[n.id]),
  )
  if (!scores.size && !relevant.length) return null
  return (
    <section className="cultureTree" aria-label="地域への帰属意識と文化史">
      {!!scores.size && (
        <>
          <header>
            <strong>地域・天体への帰属意識</strong>
            <span>居住人口で加重平均・各100点満点</span>
          </header>
          <p>
            {[...scores]
              .sort((a, b) => b[1] - a[1])
              .map(
                ([region, n]) =>
                  (bodyNames[region] ?? region) +
                  ' ' +
                  (n / residents).toFixed(1),
              )
              .join('　')}
          </p>
        </>
      )}
      {!!relevant.length && (
        <>
          <header>
            <strong>文化の成立と人口推移</strong>
            <span>全拠点の直接所属者・人</span>
          </header>
          <div className="an-scroll">
            <table>
              <thead>
                <tr>
                  <th>成立年・文化</th>
                  <th>発祥地</th>
                  <th>親文化</th>
                  <th>由来</th>
                  <th>記録年と人口</th>
                </tr>
              </thead>
              <tbody>
                {relevant.map((n) => (
                  <tr key={n.id}>
                    <th scope="row">
                      {calendarYear(n.day)}年 {n.name}
                    </th>
                    <td>{w.bases[n.origin]?.name ?? n.origin}</td>
                    <td>{names.get(n.parent) ?? n.parent}</td>
                    <td>
                      {n.reason === 'branch' ? '分岐' : '融合'}　
                      {Object.keys(n.sources)
                        .map((id) => names.get(id) ?? id)
                        .join('・')}
                    </td>
                    <td>
                      {n.history
                        ?.map(
                          ([day, count]) =>
                            calendarYear(day) +
                            '年 ' +
                            count.toLocaleString('ja-JP'),
                        )
                        .join(' → ') || '記録なし'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}
