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
          ['生活物資・サービス', v.goods],
          ['住居の充足', v.housing],
          ['設備の健全度', v.equipment],
          ['所得の購買力', earned ? v.income : null],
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
        水・食料・電力の充足率を、基礎点35点と生活物資10点、サービス15点、住居10点、設備10点、所得20点の合計に掛け、拠点ごとの得点を居住人口で加重平均します。必需品の充足が0%なら0点、50%なら最高50点です。サービスは各拠点の必要量に対する提供量で評価します。15点のうち5点には、全分野合計・医療・介護の充足率の最低値を使います。所得は就業状況別に手取り賃金・配当・給付・家族内移転を合算し、物価と生活上の要求を考慮した購買力で評価します。生活必需品には実際の購入額も反映します。無人拠点は除きます。
        {!earned &&
          '所得を計算できない場合は、生活必需品・生活物資・住居の充足度で補います。'}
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
        サービス充足率（医療・介護補正後） <b>{percentPoints(100 * needs.service)}</b>
      </span>
    </div>
  )
}
