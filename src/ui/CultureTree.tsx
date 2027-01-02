import { calendarYear } from '../sim/movementHistory'
import { initialCultures, type Culture } from '../data/cultures'
import { createCultureTree, type CulturePopulation } from '../sim/cultures'

const initialTree = createCultureTree(initialCultures)
const initialById = new Map<string, Culture>(
  initialCultures.map((c) => [c.id, c]),
)
const number = new Intl.NumberFormat('ja-JP')
const share = new Intl.NumberFormat('ja-JP', {
  style: 'percent',
  maximumFractionDigits: 1,
})

export function CultureTree({
  sites,
  derived,
}: {
  sites: CulturePopulation[]
  derived?: import('../sim/cultureEvolution').DerivedCulture[]
}) {
  const nodes = derived?.length ? [...initialCultures, ...derived] : undefined
  const origins = derived?.length
    ? new Map(derived.map((n) => [n.id, n]))
    : undefined
  const tree = nodes ? createCultureTree(nodes) : initialTree
  const byId = nodes
    ? new Map<string, Culture>(nodes.map((c) => [c.id, c]))
    : initialById
  const { direct, branches, total: residents } = tree.profile(sites)
  const unknown = direct.get('unrecorded') ?? 0
  if (!residents) return null
  // Only traverse branches represented in this view. Sort siblings by size.
  const children = new Map<string, { node: Culture; people: number }[]>()
  for (const { id, people } of branches) {
    const node = byId.get(id)!
    const siblings = children.get(node.parent)
    if (siblings) siblings.push({ node, people })
    else children.set(node.parent, [{ node, people }])
  }
  const rows: {
    id: string
    name: string
    depth: number
    history?: string
    count: number
    inclusive: number
  }[] = []
  function visit(parent: string, depth: number) {
    const group = children.get(parent)
    if (!group) return
    group.sort((a, b) => b.people - a.people)
    for (const { node, people } of group) {
      const origin = origins?.get(node.id)
      const reason =
        origin?.reason === 'fusion'
          ? '融合'
          : origin?.reason === 'branch'
            ? '分岐'
            : '地域'
      const year = origin && calendarYear(origin.day)
      const source =
        origin &&
        Object.keys(origin.sources)
          .map((id) => byId.get(id)?.name)
          .join('・')
      rows.push({
        history: origin
          ? year +
            '年 ' +
            (source ? source + 'から' : '') +
            reason +
            '　親まで' +
            node.distance
          : undefined,
        id: node.id,
        name: node.name,
        depth,
        count: direct.get(node.id) ?? 0,
        inclusive: people,
      })
      visit(node.id, depth + 1)
    }
  }
  visit('root', 0)
  if (unknown)
    rows.push({
      id: 'unrecorded',
      name: '出自未記録',
      depth: 0,
      count: unknown,
      inclusive: unknown,
    })
  return (
    <section className="cultureTree" aria-label="文化の系譜">
      <header>
        <strong>文化の系譜</strong>
        <span>拠点の居住者　{number.format(residents)}人</span>
      </header>
      <p>
        直接所属はその文化を名乗る人数です。子文化を含む人数は親子の間で重複します。航行中の乗客と軌道集積所の居住者は集計外です。
      </p>
      <div className="an-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">文化</th>
              <th scope="col">直接所属（人）</th>
              <th scope="col">直接所属の割合</th>
              <th scope="col">子文化を含む（人）</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ id, name, depth, count, inclusive, history }) => (
              <tr key={id}>
                <th scope="row" style={{ paddingInlineStart: 10 + depth * 18 }}>
                  {depth > 0 && <span aria-hidden>└ </span>}
                  {name}
                  {history && <small>　{history}</small>}
                </th>
                <td>{number.format(count)}</td>
                <td>
                  <div className="cultureShare">
                    <span aria-hidden>
                      <i style={{ width: (100 * count) / residents + '%' }} />
                    </span>
                    {count > 0 && count / residents < 0.001
                      ? '0.1%未満'
                      : share.format(count / residents)}
                  </div>
                </td>
                <td>{number.format(inclusive)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}
