import { ringSeats, spinGravity, gravityPenalty } from '../sim/frontier'
import { bodyNames } from '../sim/core'
import type { Base, World } from '../sim/types'
import {
  creditAmount,
  compactAmount,
  percentPoints,
  headcount,
} from './credits'
import './productionMethod.css'
export function Frontier({ w, b }: { w: World; b: Base }) {
  const r = b.ring,
    d = b.deposit
  if (!r && !d) return null
  const rate = w.usdPerCr ?? 1
  const rows = r
    ? [
        ['回転半径', r.radius + ' m'],
        ['回転数', r.rpm.toFixed(2) + ' rpm'],
        ['人工重力', spinGravity(r.radius, r.rpm).toFixed(2) + ' g'],
        ['稼働率', percentPoints(r.service * 100)],
        ['運用可能席', headcount(ringSeats(r) + (b.works?.ringSeats ?? 0))],
        ['遮蔽材', creditAmount(r.shielding)],
        ['構造材', creditAmount(r.structure)],
        [
          '低重力の追加死亡率（仮説）',
          percentPoints(gravityPenalty(b) * 100) + '/年',
        ],
      ]
    : d
      ? [
          ['操業方式', d.method],
          ['鉱石品位', percentPoints(d.grade * 100)],
          ['可採金属残量', compactAmount(d.remaining)],
          ['採掘済み', percentPoints(100 * (1 - d.remaining / d.initial))],
          ['輸送費の見積もり', creditAmount(d.freight * rate) + ' Cr/単位'],
          ['見込利益', creditAmount(d.margin * rate) + ' Cr/単位'],
        ]
      : []
  return (
    <section
      className="methodPanel"
      aria-label={r ? '軌道居住区' : '小惑星開発'}
    >
      <div className="methodHeading">
        <strong>
          {bodyNames[b.bodyId]} · {r ? '軌道居住区' : '無人鉱区'}
        </strong>
        <span>
          {r
            ? r.yardDemand
              ? '近隣の造船所に需要あり'
              : '造船所の需要待ち'
            : d?.method}
        </span>
      </div>
      <div className="methodFlow">
        {rows.map(([name, value]) => (
          <div key={name}>
            <small>{name}</small>
            <b>{value}</b>
          </div>
        ))}
      </div>
      <p>
        {r
          ? '遮蔽と構造材、電力、食料、保守で収容力が変わります。親天体の人口・GDPにはこの拠点を一度だけ含みます。'
          : '輸送費を含む採算で操業方式を見直し、12期連続の不採算または可採金属の枯渇で撤退します。'}
      </p>
    </section>
  )
}
