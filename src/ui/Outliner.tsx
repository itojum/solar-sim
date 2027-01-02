import { useState } from 'react'
import { Pin, ArrowDownUp, ArrowUpRight } from 'lucide-react'
import { delta, type Lens, type Row, type observe } from './lenses'
import { names, planets } from './common'
import { Combo } from './Combo'
import type { World } from '../sim/types'
import { creditAmount, headcount } from './credits'

export function Outliner({
  w,
  body,
  data,
  lens,
  pins,
  pin,
  inspect,
  showBody,
}: {
  w: World
  body: string
  data: ReturnType<typeof observe>
  lens: Lens
  pins: string[]
  pin: (id: string) => void
  inspect: (r: Row) => void
  showBody: (id: string) => void
}) {
  const [order, sort] = useState(lens === '経済' || lens === '暮らし' ? 1 : -1)
  const [selected, select] = useState('')
  const [expanded, expand] = useState(lens === '危機')
  const all = [...data.countries, ...data.bodies]
  for (const id of pins)
    if (!all.some((r) => r.id === id) && names[id])
      all.push({ type: 'body', id, name: names[id], value: '未入植', sort: 0 })
  const fixed = all.filter((r) => pins.includes(r.id))
  const metric =
    lens === '経済'
      ? !data.compare
        ? '1人当たりGDP'
        : '実質GDP・前年比'
      : lens === '暮らし'
        ? '生活水準'
        : lens === '貿易・航路'
          ? '出発日順'
          : '居住人口'
  function entry(r: Row, key: string) {
    const active = key === selected
    const f = w.factions[r.id]
    const a = f?.accounts ?? w.bodyAccounts?.[r.id] ?? w.bases[r.id]?.accounts
    const pinned = pins.includes(r.id)
    return (
      <div className="watchEntry" key={key}>
        <div className="watchRow">
          <button
            aria-expanded={active}
            onClick={() => select(active ? '' : key)}
            title={r.detail}
          >
            {r.color && <i style={{ background: r.color }} />}
            <span>{r.name}</span>
            <b>{r.value}</b>
            {r.growth != null && (
              <small title="12決算前比">{delta(r.growth)}</small>
            )}
          </button>
          {(r.type === 'nation' || r.type === 'body') && (
            <button
              aria-label={r.name + 'をピン留め'}
              aria-pressed={pinned}
              onClick={() => pin(r.id)}
            >
              <Pin size={14} />
            </button>
          )}
        </div>
        {active && (
          <div className="watchSummary">
            {r.detail && <span>{r.detail}</span>}
            {f && a?.residents != null && lens !== '政治' && (
              <span>{headcount(a.residents)}</span>
            )}
            {a && (
              <span>
                名目GDP {creditAmount(a.gdp * (w.usdPerCr ?? 1))} Cr / 年
              </span>
            )}
            <button onClick={() => inspect(r)}>
              {r.type === 'ship' ? '航路を追う' : '詳細を開く'}
              <ArrowUpRight size={14} />
            </button>
          </div>
        )}
      </div>
    )
  }
  const listing = (list: Row[], key: string) =>
    list
      .filter((r) => !pins.includes(r.id))
      .sort((a, b) =>
        a.sort === b.sort
          ? 0
          : !Number.isFinite(a.sort)
            ? 1
            : !Number.isFinite(b.sort)
              ? -1
              : order * (a.sort - b.sort),
      )
      .map((r) => entry(r, key + r.id))
  return (
    <aside className="outliner">
      <div className="watchTop">
        <Combo
          aria-label="天体を選択"
          value={body}
          onChange={(e) => showBody(e.target.value)}
        >
          <option value="" disabled>
            天体を探す
          </option>
          {planets.map((id) => (
            <option value={id} key={id}>
              {names[id]}
            </option>
          ))}
        </Combo>
        {body && <button onClick={() => showBody(body)}>天体を見る</button>}
        {body && (
          <button
            aria-pressed={pins.includes(body)}
            aria-label={names[body] + 'をピン留め'}
            onClick={() => pin(body)}
          >
            <Pin size={15} />
          </button>
        )}
      </div>
      <div className="watchScroll">
        {!!data.alerts.length && (
          <section className="watchAlerts">
            <h3>異常</h3>
            {data.alerts
              .slice(0, expanded ? undefined : 3)
              .map((r) => entry(r, 'alert' + r.id))}
            {data.alerts.length > 3 && (
              <button className="backWatch" onClick={() => expand(!expanded)}>
                {expanded
                  ? '折りたたむ'
                  : 'ほか' + (data.alerts.length - 3) + '件'}
              </button>
            )}
          </section>
        )}

        {!!fixed.length && (
          <section>
            <h3>ピン留め</h3>
            {fixed.map((r) => entry(r, 'pin' + r.id))}
          </section>
        )}
        {lens !== '危機' && (
          <section>
            <button className="sortWatch" onClick={() => sort(-order)}>
              <ArrowDownUp size={14} />
              {lens === '貿易・航路' ? '貨物航路' : '国家'}　{metric}{' '}
              {order === 1 ? '↑' : '↓'}
            </button>
            {listing(data.rows, 'row')}
            {lens === '貿易・航路' &&
              data.countries.some((r) => r.sort > 0) && (
                <>
                  <h3>国別輸出額・年換算</h3>
                  {listing(
                    data.countries.filter((r) => r.sort > 0),
                    'export',
                  )}
                </>
              )}
          </section>
        )}
      </div>
    </aside>
  )
}
