import { useState, useMemo } from 'react'
import { products } from '../sim/products'
import { YEAR } from '../sim/core'
import type { Save } from '../worker/types'
import { Combo } from './Combo'
import { LineChart } from './LineChart'
import { useCountryComparison } from './CountryComparison'
import { names, planets } from './common'
import { fineAmount } from './credits'
import { outputSeries, type OutputScope } from './outputSeries'

const scopes: OutputScope[] = ['世界全体', '天体別', '国別', '拠点別']
export function OutputHistory({ save, years }: { save: Save; years: number }) {
  const { world: w, series } = save
  const [item, select] = useState(0)
  const [scope, show] = useState<OutputScope>('世界全体')
  const [body, chooseBody] = useState('earth')
  const [base, chooseBase] = useState(() => Object.keys(w.bases)[0])
  const { countries, picker, remove } = useCountryComparison(w)
  const national = scope === '国別'
  const { days, lines, missing } = useMemo(() => {
    const rows = years
      ? series.filter((s) => s.day >= w.day - years * YEAR)
      : series
    const targets = national
      ? countries
      : scope === '天体別'
        ? [{ id: body, name: names[body] }]
        : scope === '拠点別'
          ? w.bases[base]
            ? [w.bases[base]]
            : []
          : [{ id: 'world', name: '世界全体' }]
    const values = outputSeries(
      rows,
      item,
      scope,
      targets.map((t) => t.id),
    )
    return {
      days: rows.map((s) => s.day),
      missing: rows.some((s) => !s.output),
      lines: targets.map(({ id, name }, i) => ({
        key: id,
        name,
        color: national ? countries[i].color : '#61dcff',
        values: values[i],
        label: national ? (
          <button
            type="button"
            className="stateSwitch"
            aria-label={name + 'を比較から外す'}
            onClick={() => remove(id)}
          >
            {name} ×
          </button>
        ) : (
          name
        ),
      })),
    }
  }, [
    years,
    series,
    w.day,
    w.bases,
    scope,
    item,
    base,
    body,
    countries,
    national,
    remove,
  ])
  return (
    <>
      <div className="an-tools chartTools">
        <label>
          品目
          <Combo
            value={item}
            aria-label="産出量の品目"
            onChange={(e) => select(Number(e.target.value))}
          >
            {products.map((p, i) => (
              <option key={i} value={i}>
                {p.name}
              </option>
            ))}
          </Combo>
        </label>
        <div className="an-switch" role="group" aria-label="産出量の集計範囲">
          {scopes.map((s) => (
            <button key={s} aria-pressed={scope === s} onClick={() => show(s)}>
              {s}
            </button>
          ))}
        </div>
        {national && picker}
        {scope === '天体別' && (
          <label>
            天体
            <Combo
              value={body}
              aria-label="産出量を表示する天体"
              onChange={(e) => chooseBody(e.target.value)}
            >
              {planets.map((id) => (
                <option key={id} value={id}>
                  {names[id]}
                </option>
              ))}
            </Combo>
          </label>
        )}
        {scope === '拠点別' && (
          <label>
            拠点
            <Combo
              value={base}
              aria-label="産出量を表示する拠点"
              onChange={(e) => chooseBase(e.target.value)}
            >
              {Object.values(w.bases).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ・ {names[b.bodyId]}
                </option>
              ))}
            </Combo>
          </label>
        )}
      </div>
      <LineChart
        title={products[item].name + 'の産出量の推移'}
        days={days}
        lines={lines}
        unit="単位 / 年"
        format={(n) => fineAmount(n) + ' 単位'}
        waiting={
          !lines.length
            ? '比較する国を選択してください。'
            : '対象の記録が2年分そろうと推移を表示します。'
        }
      />
      <p className="an-note">
        各拠点で実際に生産した数量を決算日が属する年に合計し、1年分に換算します。輸入や在庫は含みません。
        {national &&
          '決算時の所属国に計上します。凡例の国名で比較から外せます。'}
        {missing && '旧セーブなどで産出量の記録が欠けている年は空欄です。'}
      </p>
    </>
  )
}
