import { Note } from './Note'
import type { Base, World } from '../sim/types'
import { services } from '../sim/services'
import { techs, techNames, levelMark } from '../sim/core'
import { creditAmount, headcount, percentPoints } from './credits'
import './demography.css'

export function Services({ bases, w }: { bases: Base[]; w: World }) {
  const rows = services.map((name) => {
    let need = 0,
      orders = 0,
      capacity = 0,
      served = 0,
      waiting = 0,
      workers = 0,
      price = 0,
      weighted = 0
    for (const b of bases) {
      if (!b.population || b.status === 'abandoned') continue
      const m = b.serviceMarket?.[name]
      if (!m) continue
      need += m.need
      orders += m.orders
      capacity += m.capacity
      served += m.served
      waiting += m.waiting
      workers += b.businesses?.[name]?.workers ?? 0
      price += m.price * m.need
      weighted += m.need
    }
    return {
      name,
      need,
      orders,
      capacity,
      served,
      waiting,
      workers,
      price: weighted ? (price / weighted) * (w.usdPerCr ?? 1) : null,
    }
  })
  // Unless some demand goes unaffordable, orders repeat the needed amount.
  const unordered = rows.some((r) => r.need - r.orders > r.need * 0.001)
  const quantity = (x: number) => (x > 0 && x < 1 ? '<1' : headcount(x))
  return (
    <section className="census svc">
      <header>
        <strong>サービス需給</strong>
        <span>
          最新決算　30日間 ｜ 数量は人月（1人が30日間に使う標準量）・単価はCr
        </span>
      </header>
      {!rows.some((r) => r.need) ? (
        <p>利用実績はまだありません。</p>
      ) : (
        <div className="svcScroll">
          <table>
            <thead>
              <tr>
                {[
                  '分野',
                  '従業員',
                  '必要量',
                  ...(unordered ? ['注文'] : []),
                  '供給能力',
                  '利用量',
                  '待機',
                  '単価',
                  '充足率',
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.name}>
                  <th>{r.name}</th>
                  {[
                    r.workers,
                    r.need,
                    ...(unordered ? [r.orders] : []),
                    r.capacity,
                    r.served,
                    r.waiting,
                  ].map((v, i) => (
                    <td key={i}>{quantity(v)}</td>
                  ))}
                  <td>{creditAmount(r.price)}</td>
                  <td>
                    {r.need ? (
                      <>
                        <meter
                          min={0}
                          low={0.5}
                          high={0.8}
                          optimum={1}
                          max={1}
                          value={r.served / r.need}
                        />
                        {percentPoints((r.served / r.need) * 100)}
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Note>
        待機には費用を負担できない分も含みます。情報通信は国内の遠隔提供で利用量が現地の供給能力を超える場合があります。必要量のうち家計が購入を希望する分が注文です。単価は必要量で加重した平均、充足率は利用量を必要量で割った値です。各拠点の雇用や収支は「施設」で確認できます。
      </Note>
    </section>
  )
}

export function LocalLevels({ b, w }: { b: Base; w: World }) {
  const f = w.factions[b.ownerId]
  const local = b.local
  if (!local || !f || b.kind === 'city') return null
  return (
    <section className="census">
      <header>
        <strong>現地の技術</strong>
        <span>現地レベル / 所属国レベル</span>
      </header>
      <div className="localLevels">
        {techs.map((t) => (
          <div key={t}>
            {techNames[t]}{' '}
            <b>
              {levelMark(t, local.levels[t])} / {levelMark(t, f.tech[t])}
            </b>
            <progress
              aria-label={techNames[t] + 'の普及進捗'}
              max={1}
              value={
                local.levels[t] >= f.tech[t] ? 1 : (local.progress[t] ?? 0)
              }
            />
          </div>
        ))}
      </div>
      <p>
        バーは次の世代の導入進捗です。実際に各施設で使える生産方式は設備の更新状況にも左右されます。
      </p>
    </section>
  )
}
