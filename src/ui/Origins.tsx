import { useMemo, useState } from 'react'
import type { Base, World } from '../sim/types'
import { consumedFrom } from '../sim/origins'
import { products } from '../sim/products'
import { Combo } from './Combo'
import { FlagName } from './common'
import { creditAmount as fmt } from './credits'
import { usePages } from './Pages'
import './producers.css'

const grey = '#5b6f83'
const pct = (p: number) =>
  p === 0 ? '0%' : p < 0.0005 ? '0.1%未満' : (100 * p).toFixed(1) + '%'

type Row = ReturnType<typeof consumedFrom>['rows'][number]

// The countries that resold a producer's goods, as shares of its row.
function Via({ row, own }: { row: Row; own: boolean }) {
  // Traces too small to print would only hide the routes that matter.
  const via = row.via.filter((v) => v.qty / row.qty >= 0.001)
  if (!via.length) return row.qty > 0 && !own ? '直接' : '―'
  const parts = via.map((v) => v.f.name + ' ' + pct(v.qty / row.qty))
  return (
    <span title={parts.join('、')}>
      {parts.slice(0, 2).join('、')}
      {parts.length > 2 && 'ほか' + (parts.length - 2) + 'か国'}
    </span>
  )
}

// Where the goods consumed by the viewed bases were made, by country.
export function Origins({
  world,
  bases,
  place,
  item,
  pick,
  nation,
}: {
  world: World
  bases: Base[]
  // Name of the viewed country, body or base
  place: string
  item: number
  pick: (id: number) => void
  // The viewed country, or the owner of the viewed base. Always listed.
  nation?: string
}) {
  const [focus, set] = useState('')
  const { total, unknown, rows } = useMemo(
    () => consumedFrom(world, bases, item),
    [world, bases, item],
  )
  const ranked: (Row & { rank?: number })[] = rows.map((r, i) => ({
    ...r,
    rank: i + 1,
  }))
  const { rows: shown, pager } = usePages(ranked, '生産国', item)
  const own = nation ? world.factions[nation] : undefined
  const listed =
    own && !shown.some((r) => r.f.id === own.id)
      ? [
          ...shown,
          ranked.find((r) => r.f.id === own.id) ?? {
            f: own,
            qty: 0,
            share: 0,
            via: [],
          },
        ]
      : shown
  let pos = 0
  const slice = (color: string, share: number) => {
    const start = pos
    pos += share * 100
    return color + ' ' + start + '% ' + pos + '%'
  }
  const stops = rows.map((r) => slice(r.f.color, r.share))
  if (unknown > 0) stops.push(slice(grey, unknown / total))
  const active = rows.find((r) => r.f.id === focus)
  const hover = (id: string) => ({
    tabIndex: 0,
    onFocus: () => set(id),
    onBlur: () => set(''),
    onMouseEnter: () => set(id),
    onMouseLeave: () => set(''),
  })
  const { name } = products[item]
  return (
    <section className="producerPanel">
      <div className="an-tools">
        <strong>{place}で消費した品目の生産国</strong>
        <Combo
          aria-label="生産国を表示する品目"
          value={String(item)}
          onChange={(e) => pick(Number(e.target.value))}
        >
          {products.map((p, i) => (
            <option key={i} value={String(i)}>
              {p.name}
            </option>
          ))}
        </Combo>
      </div>
      {!total ? (
        <p className="an-note">この期間に{name}の消費がありません。</p>
      ) : (
        <div className="producerGrid originGrid">
          <div
            className="producerWheel"
            role="img"
            aria-label={
              name +
              'の消費量の生産国別構成比 ' +
              rows.map((r) => r.f.name + pct(r.share)).join('、')
            }
            style={{ background: 'conic-gradient(' + stops.join(',') + ')' }}
          >
            <div>
              <small>{active?.f.name ?? name}</small>
              <b>{active ? pct(active.share) : fmt(total)}</b>
              <small>{active ? '構成比' : '消費量'}</small>
            </div>
          </div>
          <div className="producerRows originRows">
            {pager}
            <table>
              <thead>
                <tr>
                  <th>順位</th>
                  <th>生産国</th>
                  <th>消費量</th>
                  <th>割合</th>
                  <th>経由国</th>
                </tr>
              </thead>
              <tbody>
                {listed.map((row) => {
                  const { f, qty, share, rank } = row
                  return (
                    <tr
                      key={f.id}
                      className={f.id === nation ? 'producerOwn' : undefined}
                      {...hover(f.id)}
                    >
                      <td>{rank ?? '―'}</td>
                      <td>
                        <FlagName f={f} />
                      </td>
                      <td>{fmt(qty)}</td>
                      <td>{pct(share)}</td>
                      <td>
                        <Via row={row} own={f.id === nation} />
                      </td>
                    </tr>
                  )
                })}
                {unknown > 0 && (
                  <tr>
                    <td>―</td>
                    <td style={{ color: grey }}>産地の記録なし</td>
                    <td>{fmt(unknown)}</td>
                    <td>{pct(unknown / total)}</td>
                    <td>―</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <p className="an-note">
        決算1期（30日）あたりの消費量を、その品目を作った国で分けます。工場などが原料に使った分と自国の生産を含みます。他国を経由して買った品目も、作った国に数え、最後に売った国を「経由国」に示します。経由国の割合は、その生産国の品のうちの割合です。生産国の割合は拠点の在庫の産地構成による推計です。「産地の記録なし」は、記録を始める前からあった在庫です。
      </p>
    </section>
  )
}
