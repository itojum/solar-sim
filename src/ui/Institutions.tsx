import type { Base, World } from '../sim/types'
import { creditAmount } from './credits'
import { date } from './common'
export function Institutions({ w, b }: { w: World; b: Base }) {
  const a = b.institutions
  if (!a) return null
  const cash = (v: number) => creditAmount(v * (w.usdPerCr ?? 1)) + ' Cr'
  const loan = a.loan
  const rows = [
    [
      '開発融資残高',
      loan
        ? loan.lender + ' → ' + loan.borrower + ' ' + cash(loan.balance)
        : 'なし',
    ],
    ['累計返済 / 貸倒', cash(a.repaid) + ' / ' + cash(a.defaults)],
    ['貨物保険準備金', cash(a.pool)],
    ['累計保険料 / 補償', cash(a.premiums) + ' / ' + cash(a.claims)],
    [
      '遭難件数 / 港のリスク',
      a.losses + ' 件 / ' + (a.risk * 100).toFixed(1) + '%',
    ],
    [
      '再教育修了 / 費用累計',
      a.graduates.toLocaleString('ja-JP') + ' 人 / ' + cash(a.tuition),
    ],
    [
      '再教育中',
      a.cohort
        ? a.cohort.people.toLocaleString('ja-JP') +
          ' 人 ・ ' +
          date(a.cohort.due) +
          ' 修了予定'
        : 'なし',
    ],
    [
      'AI計算設備の稼働規模',
      Math.round(a.computing).toLocaleString('ja-JP') + ' 単位',
    ],
    [
      '労働安全・自治・拠点防衛',
      [
        a.safety ? '安全対策' : '',
        a.autonomy ? '地方自治' : '',
        a.ready ? '防衛網' : '',
      ]
        .filter(Boolean)
        .join(' ・ ') || '未整備',
    ],
  ]
  return (
    <section className="lifeSupport">
      <h3>民間金融と社会制度</h3>
      <dl>
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <p className="an-note">
        保険は港ごとの積立方式。事故時の補償は契約限度と準備金の範囲内です。封鎖・遭難が続くと保険料と必要備蓄が上がります。
      </p>
    </section>
  )
}
