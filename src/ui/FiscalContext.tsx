import { consumptionRate } from '../sim/tax'
import type { Faction } from '../sim/types'
import { creditAmount, headcount, percentPoints } from './credits'

export function FiscalContext({
  faction,
  rate,
}: {
  faction: Faction
  rate: number
}) {
  const a = faction.accounts,
    b = faction.budget
  if (!a || !b) return null
  const pop = a.residents
  const pct = (v: number) => percentPoints(100 * v, true)
  const payroll = b.taxablePayroll
  return (
    <section className="finPanel" aria-label="人口と歳入の比較">
      <div className="finKey">
        <span>
          決算時人口　
          <b>{pop == null ? '―' : headcount(pop)}</b>
        </span>
        <span>
          名目GDP　<b>{creditAmount(rate * a.gdp)} Cr / 年</b>
        </span>
        <span>
          歳入の対GDP比　
          <b>
            {a.gdp > 0 ? percentPoints((100 * b.revenue) / a.gdp, true) : '―'}
          </b>
        </span>
        <span>
          1人当たりGDP　
          <b>{pop ? creditAmount((rate * a.gdp) / pop) + ' Cr / 年' : '―'}</b>
        </span>
        <span>
          1人当たり歳入　
          <b>
            {pop ? creditAmount((rate * b.revenue) / pop) + ' Cr / 年' : '―'}
          </b>
        </span>
      </div>
      <p className="an-note">
        GDPは生産額から中間投入額を引いた付加価値です。歳入には所得税・法人税・消費税・関税・医療保険料と政府間の受取額を含みます。どちらも同じ期間の決算から年換算し、1人当たりの額には決算時の居住人口を使います。
        {pop == null ? '旧記録の人口は次の決算から反映されます。' : ''}
      </p>
      <div className="incomeBreakdown" aria-label="所得税の計算">
        <div>
          <span>課税給与総額（年換算）</span>
          <b>{payroll == null ? '―' : creditAmount(payroll * rate) + ' Cr'}</b>
        </div>
        <i>×</i>
        <div>
          <span>実効所得税率</span>
          <b>{payroll && payroll > 0 ? pct(b.income / payroll) : '―'}</b>
        </div>
        <i>＝</i>
        <div>
          <span>所得税収（年換算）</span>
          <b>{creditAmount(b.income * rate)} Cr</b>
        </div>
      </div>
      <p className="an-note">
        {b.finance && (
          <>
            最新決算の税率 {pct(b.finance.incomeRate)}　次期{' '}
            {pct(b.nextIncomeRate ?? b.finance.incomeRate)}。{' '}
          </>
        )}
        {payroll == null
          ? '旧記録に給与総額がないため、実効税率は未集計です。'
          : '未払いの給与は支給時に課税します。年換算は30日分 ×（365.2425 ÷ 30）です。'}
      </p>
      {a.household != null && (
        <p className="an-note">
          消費税　家計向けの供給額 {creditAmount(a.household * rate)} Cr / 年 ×{' '}
          {consumptionRate * 100}% ＝ {creditAmount(b.consumption * rate)} Cr /
          年。水・電力・食料・燃料・生活物資・サービスのうち家計が購入した分を税抜価格で評価します。生産用の原料・設備、売れ残り、廃棄分は含みません。
        </p>
      )}
    </section>
  )
}
