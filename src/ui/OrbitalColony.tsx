import type { Base, World } from '../sim/types'
import { orbitStatus } from './orbitStatus'
import { fineAmount } from './credits'
import { date } from './common'
import { Note } from './Note'
import './productionMethod.css'

export function OrbitalColony({ w, b }: { w: World; b: Base }) {
  const d = w.orbitalDepots?.[b.id],
    a = d?.colony
  if (!d || !a) return null
  const h = d.habitat,
    link = b.orbitalLink
  const cr = (n: number) => fineAmount(n * (w.usdPerCr ?? 1)) + ' Cr'
  const rows = [
    ['居住者 / 過去最多', (h?.people ?? 0) + '人 / ' + a.peak + '人'],
    ['設備', a.modules + '区画'],
    ['増設 / 縮小', a.expansions + '回 / ' + a.contractions + '回'],
    ['退避・転出累計', (h?.evacuated ?? 0) + '人'],
    ['送電料収入', cr(a.sales)],
    ['微小重力試験の対象量', fineAmount(a.trials ?? 0)],
    ['結晶試験料収入', cr(a.labFees ?? 0)],
    ['建設・補給・給与支出', cr(a.outlay)],
    ['給与未払い', cr(h?.arrears ?? 0)],
    ['発電燃料の節約', fineAmount(link?.gridFuel ?? 0)],
    ['貨物便の燃料節約', fineAmount(link?.freightFuel ?? 0)],
    ['移住船の燃料節約', fineAmount(link?.linerFuel ?? 0)],
    ['輸送の消費燃料', fineAmount(a.propellant)],
    ['造船の金属節約', fineAmount(link?.hullMetal ?? 0)],
    ['建設・補給便', a.lifts + '便'],
  ]
  return (
    <section className="methodPanel" aria-label="軌道コロニー">
      <div className="methodHeading">
        <strong>軌道コロニー</strong>
        <span>{orbitStatus(w.day, d, b)}</span>
        <small>{date(a.since)} 着工</small>
      </div>
      <div className="methodFlow">
        {rows.map(([label, value]) => (
          <div key={label}>
            <small>{label}</small>
            <b>{value}</b>
          </div>
        ))}
      </div>
      {!d.retired && (
        <p>
          軌道在庫　水 {fineAmount(d.stock.water)}　食料{' '}
          {fineAmount(d.stock.food)}　金属 {fineAmount(d.stock.metal)}　電力{' '}
          {fineAmount(d.stock.energy)}
          {d.flight &&
            (d.flight.arrival > w.day
              ? '　' + date(d.flight.arrival) + ' 到着予定'
              : '　引き渡し待ち')}
        </p>
      )}
      <Note title="集計範囲と送電契約">
        居住者は地上人口から移動し、天体・国の人口に含まれます。収入・支出・節約量は着工からの累計です。発電会社が節約した燃料代の最大65%を支払い、燃料の節約量には建設・補給便の消費を含めません。
      </Note>
    </section>
  )
}
