import { countryLimit } from './countryLimit'
import { usePages } from './Pages'
import { useState } from 'react'
import type { Base, World } from '../sim/types'
import { products } from '../sim/products'
import { FlagName } from './common'
import { Combo } from './Combo'
import './producers.css'

export function shares(w: World, bases: Base[], item: number) {
  const totals = new Map<string, number>()
  let total = 0
  for (const b of bases) {
    if (b.status === 'abandoned') continue
    const q = b.plant?.made[item] ?? 0
    if (!(q > 0) || !Number.isFinite(q) || !w.factions[b.ownerId]) continue
    total += q
    totals.set(b.ownerId, (totals.get(b.ownerId) ?? 0) + q)
  }
  const rows = Array.from(totals, ([id, qty]) => ({
    f: w.factions[id],
    qty,
    share: qty / total,
  })).sort((a, b) => b.qty - a.qty)
  return { total, rows }
}
const volume = (q: number) =>
  q > 0 && q < 0.001
    ? '0.001未満'
    : q.toLocaleString('ja-JP', { maximumFractionDigits: 3 })
export function Producers({
  world,
  bases,
  item,
  pick,
}: {
  world: World
  bases: Base[]
  item: number
  pick?: (id: number) => void
}) {
  const [local, choose] = useState(false)
  const [focus, set] = useState('')
  const { total, rows } = shares(
    world,
    local ? bases : Object.values(world.bases),
    item,
  )
  const { rows: shown, pager } = usePages(
    rows,
    '生産国',
    item + '/' + local,
    countryLimit(world),
  )
  let pos = 0
  const stops = shown.map(({ f, share }) => {
    const start = pos
    pos += share * 100
    return f.color + ' ' + start + '% ' + pos + '%'
  })
  if (shown.length < rows.length) stops.push('#5b6f83 ' + pos + '% 100%')
  const active = shown.find((r) => r.f.id === focus)
  const pct = (p: number) =>
    p < 0.0005 ? '0.1%未満' : (100 * p).toFixed(1) + '%'
  return (
    <section className="producerPanel">
      <div className="an-tools">
        <strong>生産国の割合</strong>
        {pick && (
          <Combo
            aria-label="詳細を表示する品目"
            value={String(item)}
            onChange={(e) => pick(Number(e.target.value))}
          >
            {products.map((p, i) => (
              <option key={i} value={String(i)}>
                {p.name}
              </option>
            ))}
          </Combo>
        )}
        <div className="an-switch">
          {['世界全体', '選択範囲'].map((s, i) => (
            <button
              key={s}
              aria-pressed={local === !!i}
              onClick={() => {
                choose(!!i)
                set('')
              }}
            >
              {s}
            </button>
          ))}
        </div>
      </div>
      {!total ? (
        <p className="an-note">この期間に生産実績がありません。</p>
      ) : (
        <div className="producerGrid">
          <div
            className="producerWheel"
            role="img"
            aria-label={
              products[item].name +
              'の生産国別構成比 ' +
              shown.map((r) => r.f.name + pct(r.share)).join('、') +
              (shown.length < rows.length
                ? '、その他' + pct(1 - pos / 100)
                : '')
            }
            style={{
              background:
                rows.length === 1
                  ? rows[0].f.color
                  : 'conic-gradient(' + stops.join(',') + ')',
            }}
          >
            <div>
              <small>{active?.f.name ?? products[item].name}</small>
              <b>{active ? pct(active.share) : volume(total)}</b>
              <small>{active ? '構成比' : '総生産量'}</small>
            </div>
          </div>
          <div className="producerRows">
            {pager}
            {shown.length < rows.length && (
              <small>灰色はページ外の国（{pct(1 - pos / 100)}）</small>
            )}
            <table>
              <thead>
                <tr>
                  <th>生産国</th>
                  <th>生産量</th>
                  <th>割合</th>
                </tr>
              </thead>
              <tbody>
                {shown.map(({ f, qty, share }) => (
                  <tr
                    key={f.id}
                    tabIndex={0}
                    onFocus={() => set(f.id)}
                    onBlur={() => set('')}
                    onMouseEnter={() => set(f.id)}
                    onMouseLeave={() => set('')}
                  >
                    <td>
                      <i style={{ background: f.color }} />
                      <FlagName f={f} />
                    </td>
                    <td>{volume(qty)}</td>
                    <td>{pct(share)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <p className="an-note">
        決算1期（30日）あたりの生産量を拠点の所属国別に集計。輸入・在庫は含みません。選択範囲は一覧の対象拠点に限定します。生産国は現在の所属で集計します。
      </p>
    </section>
  )
}
