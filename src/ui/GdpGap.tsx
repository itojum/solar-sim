import { date } from './common'
import { percentPoints } from './credits'

export function GdpGap({
  day,
  deflator,
  growth,
}: {
  day: number
  deflator?: number | null
  growth?: number
}) {
  if (deflator == null || !Number.isFinite(deflator) || deflator <= 0)
    return null
  const difference = deflator - 100
  return (
    <details className="an-note">
      <summary>名目と実質の差</summary>
      {date(day)} 決算のGDPデフレーターは <strong>{deflator.toFixed(2)}</strong>
      {growth != null && Number.isFinite(growth) && (
        <>（前年比 {percentPoints(growth * 100)}）</>
      )}
      。
      {Math.abs(difference) < 0.005 ? (
        '名目GDPと実質GDPはほぼ同額です。'
      ) : (
        <>
          名目GDPは実質GDPを{' '}
          <strong>{percentPoints(Math.abs(difference))}</strong>
          {difference > 0 ? '上回ります。' : '下回ります。'}
        </>
      )}
      同じ比率でも、実質GDPが増えると金額の差は広がります。
    </details>
  )
}
