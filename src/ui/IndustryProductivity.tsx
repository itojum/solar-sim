import {
  productivityRows,
  worldProductivity,
} from '../sim/industryProductivity'
import type { Save } from '../worker/types'
import { compactAmount, creditAmount, fineAmount } from './credits'
import { Note } from './Note'
import { usePages } from './Pages'

export function IndustryProductivity({
  save,
  averaged,
}: {
  save: Save
  averaged?: boolean
}) {
  const mean = save.average?.mean
  const snapshot = averaged ? mean?.productivity : mean?.['productivity:last']
  const count = averaged ? (mean?.['productivity:count']?.[0] ?? 1) : 1
  const data = snapshot
    ? productivityRows(snapshot)
    : worldProductivity(save.world)
  const { rows, pager } = usePages(data, '産業別の労働生産性')
  if (!data.length) return null
  return (
    <section aria-label="産業別の労働生産性">
      <div className="wsHeading">
        <b>
          世界の労働生産性（推計）　
          {count > 1 ? '直近' + count + '期平均' : '直近1期'}
        </b>
        {pager}
      </div>
      <div className="an-scroll wsScroll">
        <table>
          <thead>
            <tr>
              <th>産業</th>
              <th>実質付加価値（Cr/年）</th>
              <th>推定労働時間（人時/年）</th>
              <th>労働生産性（Cr/人時）</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ name, real, hours, perHour, missing }) => (
              <tr key={name}>
                <td>{name}</td>
                <td>{creditAmount(real)}</td>
                <td>{missing ? '―' : compactAmount(hours)}</td>
                <td>{fineAmount(perHour)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Note title="労働生産性の読み方">
        全事業所の実質付加価値を推定労働時間で割ります。企業の売上順位とは集計範囲も異なります。
        労働時間は各決算時の就業者数と週の勤務時間から年換算し、自給農民は週40時間と仮定します。
        商業・生活支援には家賃や貿易差益も含みます。公共部門の専任人時は分離できません。
        人時がゼロまたは不明の産業は生産性を「―」で示します。
      </Note>
    </section>
  )
}
