import { asteroids } from '../data/asteroids'
import { ChevronRight, Orbit, ChartNoAxesColumn } from 'lucide-react'
import { childrenOf, moons, parentOf } from '../data/moons'
import { environments } from '../data/environments'
import type { World } from '../sim/types'
import { amount, names } from './common'

export function thumbnail(id: string) {
  const m = moons[id] ?? asteroids[id]
  return m
    ? 'radial-gradient(circle at 35% 32%, #fff9 0%, ' +
        m.color +
        ' 26%, #0a1425 75%)'
    : 'url(/small/' + id + '.jpg)'
}
export const satellitesOf = (body: string) =>
  body === 'earth' ? ['moon'] : childrenOf(body)
export function periodLabel(id: string) {
  const days = moons[id]?.period ?? 27.32166
  return days < 1 ? (days * 24).toFixed(2) + ' 時間' : days.toFixed(2) + ' 日'
}
export function Satellites({
  body,
  w,
  choose,
  compare,
}: {
  body: string
  w: World
  choose: (id: string, open: boolean) => void
  compare?: (parent: string) => void
}) {
  const parent = parentOf(body) ?? body
  const list = satellitesOf(parent)
  if (!list.length) return null
  const m = moons[body]
  const link = compare && (
    <button className="compareMoons" onClick={() => compare(parent)}>
      <ChartNoAxesColumn size={16} />
      衛星比較
    </button>
  )
  if (body !== parent)
    return (
      <>
        <div className="moonHead">
          <button className="return" onClick={() => choose(parent, false)}>
            <Orbit />
            {names[parent]}に戻る
          </button>
          {link}
        </div>
        <p>
          {m?.environment ??
            '地球に最も近い衛星。極域の永久影には水の氷が存在する。'}
        </p>
        <div className="pair">
          公転周期
          <b>
            {periodLabel(body)}
            {m?.i > 90 ? '（逆行）' : ''}
          </b>
        </div>
        <div className="pair">
          軌道長半径<b>{(m?.a ?? 384400).toLocaleString('ja-JP')} km</b>
        </div>
      </>
    )
  const stats = new Map<string, { n: number; b: number; traffic: number }>()
  for (const id of list) stats.set(id, { n: 0, b: 0, traffic: 0 })
  for (const base of Object.values(w.bases)) {
    if (base.status === 'abandoned') continue
    const row = stats.get(base.bodyId)
    if (row) {
      row.b++
      row.n += base.population
    }
  }
  for (const s of Object.values(w.ships)) {
    const r = s.route
    if (!r || r.from === r.to) continue
    for (const id of [r.from, r.to]) {
      const row = stats.get(id)
      if (row) row.traffic++
    }
  }
  return (
    <>
      <div className="moonHead">
        <h3>
          <Orbit />
          {names[parent]}の衛星 <span>{list.length}</span>
        </h3>
        {link}
      </div>
      {environments[parent].medium === 'gas' && (
        <p>固体表面がないため、地上拠点は周囲の衛星に建設します。</p>
      )}
      {list.map((id) => {
        const { n, b, traffic } = stats.get(id)!
        return (
          <button
            key={id}
            className="satRow"
            onClick={() => choose(id, true)}
            title={moons[id]?.environment}
          >
            <i style={{ backgroundImage: thumbnail(id) }} />
            <span>
              {names[id]}
              <small>
                {n ? amount(n) + '人' : b ? '無人採掘' : '未開拓'} ・{' '}
                {periodLabel(id)}周期
              </small>
            </span>
            <time>
              {b} 拠点{traffic > 0 && <small>発着 {traffic} 隻</small>}
            </time>
            <ChevronRight />
          </button>
        )
      })}
    </>
  )
}
