import { Note } from './Note'
import { livingStandard } from '../sim/living'
import type { Base } from '../sim/types'
import { laborMetrics, laborTotals, pay } from './businessData'
import { headcount, percentPoints } from './credits'
import './living.css'

export function Living({ bases, rate = 1 }: { bases: Base[]; rate?: number }) {
  const v = livingStandard(bases)
  if (!v) return null
  const totals = laborTotals(bases)
  const work = totals && laborMetrics(totals)
  const earned = !!work?.force
  return (
    <section className="living" aria-label="生活水準">
      <div>
        <span>生活水準</span>
        <strong>
          {v.score.toFixed(1)} <small>/ 100</small>
        </strong>
      </div>
      {(
        [
          ['水・食料・電力', v.essential],
          ['住居環境', v.housing],
          ['医療・介護', v.care],
          ['所得の購買力', earned ? v.income : null],
          ['消費の充実度', v.goods],
          ['余暇', v.leisure],
          ['安全', v.safety],
        ] as const
      ).map(([label, x]) => (
        <div key={label}>
          <span>{label}</span>
          <b>{x == null ? '未集計' : percentPoints(100 * x)}</b>
          <i>
            <i
              style={{
                width: (x ?? 0) * 100 + '%',
                background: (x ?? 0) < 0.8 ? '#ffac7c' : '#56d8d0',
              }}
            />
          </i>
        </div>
      ))}
      <Expectations needs={v.needs} />
      {work ? (
        <div className="livingLabor" aria-label="雇用の詳細">
          <div>
            <span>労働人口</span>
            <b title={headcount(work.force, true)}>{headcount(work.force)}</b>
          </div>
          <div>
            <span>雇用者数</span>
            <b title={headcount(work.employed, true)}>
              {headcount(work.employed)}
            </b>
          </div>
          <div>
            <span>失業率</span>
            <b>{percentPoints(work.unemployment, true)}</b>
          </div>
          <div>
            <span>平均月給</span>
            <b>{work.wage == null ? '―' : pay(work.wage * rate) + ' Cr'}</b>
          </div>
        </div>
      ) : (
        <p className="livingNoLabor">
          雇用・賃金は未集計です。次回の決算後に表示します。
        </p>
      )}
      <Note title="生活水準の計算方法">
        各拠点で水・食料・電力の充足率を、暮らしの6分野の評価に掛けます。必需品が0%なら0点、50%なら最高50点です。6分野は加重幾何平均でまとめ、特に低い分野が総合点に強く影響します。医療・介護、所得、消費は各20%、住居と安全は各15%、余暇は10%です。
        <br />
        必需品以外の割合は豊かさの評価です。医療・介護は利用できた量と質、消費は生活物資の種類・品質とサービス、住居は混雑と保守、余暇は労働と家庭でのケア、安全は不満・損傷・封鎖を反映します。実質手取りが増えるほど購買力の評価は緩やかに伸びます。複数拠点では居住人口で加重平均します。
        {!earned && '家計・給与の記録がない場合は基準所得を仮定します。'}
      </Note>
    </section>
  )
}

export function Expectations({
  needs,
}: {
  needs: NonNullable<ReturnType<typeof livingStandard>>['needs']
}) {
  if (!needs) return null
  return (
    <div className="livingNeeds">
      <span>
        生活上の要求量 <b>{percentPoints(100 * needs.factor)}</b>
      </span>
      <span>技術 ＋{percentPoints(100 * needs.technology)}</span>
      <span>都市化 ＋{percentPoints(100 * needs.urban)}</span>
      <span>
        サービス充足率 <b>{percentPoints(100 * needs.service)}</b>
      </span>
    </div>
  )
}
