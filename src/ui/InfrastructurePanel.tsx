import type { Base } from '../sim/types'
import { Note } from './Note'
import { creditAmount, fineAmount, percentPoints } from './credits'

// Use one closing throughout. Aggregating ratios would overstate the
// contribution of small ports, and spare slots cannot move between sites.
export function InfrastructurePanel({
  bases,
  rate,
}: {
  bases: Base[]
  rate: number
}) {
  let demand = 0,
    capacity = 0,
    publicUnits = 0,
    privateUnits = 0,
    publicCost = 0,
    privateCost = 0,
    investment = 0,
    counted = 0
  for (const b of bases) {
    const x = b.infrastructure
    if (!x?.settled || b.unmanned || b.status === 'abandoned') continue
    counted++
    demand += x.demand
    capacity += x.capacity
    publicUnits += x.publicUnits
    privateUnits += x.privateUnits
    publicCost += x.publicCost
    privateCost += x.privateCost
    investment += x.investment
  }
  if (!counted) return null
  const used = publicUnits + privateUnits
  return (
    <section className="householdPanel" aria-label="地域インフラ">
      <div className="an-tools">
        <strong>地域インフラ</strong>
        <span>直近の30日間・集計済み{counted}拠点</span>
      </div>
      <div className="houseIndicators">
        <span>
          充足率{' '}
          <b>
            {percentPoints(demand ? Math.min(100, (100 * used) / demand) : 100)}
          </b>
        </span>
        <span>
          必要枠 <b>{fineAmount(demand)}</b>
        </span>
        <span>
          供給能力 <b>{fineAmount(capacity)}</b>
        </span>
        <span>
          未充足枠 <b>{fineAmount(Math.max(0, demand - used))}</b>
        </span>
      </div>
      <div className="houseScroll">
        <table>
          <thead>
            <tr>
              <th>内訳</th>
              <th>利用枠</th>
              <th>支払額（Cr）</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>公共購入</td>
              <td>{fineAmount(publicUnits)}</td>
              <td>{creditAmount(publicCost * rate)}</td>
            </tr>
            <tr>
              <td>民間購入</td>
              <td>{fineAmount(privateUnits)}</td>
              <td>{creditAmount(privateCost * rate)}</td>
            </tr>
            <tr>
              <td>設備投資</td>
              <td>―</td>
              <td>{creditAmount(investment * rate)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <Note title="輸送・保管枠の使い方">
        1枠は貨物の質量1単位を扱う能力です。政府が公共枠を購入し、商社が不足分を買います。充足率は購入した枠の合計を必要枠の合計で割り、需要がない場合は100%とします。使わなかった枠は他の拠点や次の期には移せません。設備投資は次の期から供給能力に反映します。枠が不足すると、荷役や建設が遅れ、食料の保存期限が短くなります。
      </Note>
    </section>
  )
}
