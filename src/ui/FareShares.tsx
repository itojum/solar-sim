import { fareReasons, fareShares, type Shares } from '../sim/fareShares'
import type { Faction } from '../sim/types'
import { percentPoints } from './credits'
import { Term } from './Research'

const payers: [keyof Shares, string][] = [
  ['state', '送り出す国'],
  ['host', '受け入れ国'],
  ['firms', '受け入れ先の企業'],
  ['self', '本人'],
]
export const splitText = (s: Shares) =>
  payers.map(([k, name]) => name + percentPoints(s[k] * 100)).join('・')

// How a nation splits the fare of its own emigrants, and why.
export function FareShares({ f }: { f: Faction }) {
  const s = fareShares(f, f)
  const reasons = fareReasons(f)
  return (
    <div className="fareShares">
      <Term
        name="移住費用の分担"
        tip="ほかの天体への運賃を誰が払うかです。国の価値観と財政路線で決まります。外国へ移る場合は、相手国の性質から受け入れ側の割合を決め、残りをこの国と本人で分けます。払えない人がいると、その分だけ便が小さくなります。"
      />
      <dl>
        {payers.map(([k, name]) => (
          <div key={k}>
            <dt>{name}</dt>
            <dd>{percentPoints(s[k] * 100)}</dd>
          </div>
        ))}
      </dl>
      <small>
        国内の拠点どうしの場合。
        {reasons.length
          ? '理由：' + reasons.join('。') + '。'
          : '目立った傾向のない国の標準の割合です。'}
      </small>
    </div>
  )
}
