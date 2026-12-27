import { usePages } from './Pages'
import { Part } from './Part'
import { Note } from './Note'
import { ProductView } from './Accounts'
import { products, retention } from '../sim/products'
import { useMemo, useState } from 'react'
import { LineChart, type Line } from './LineChart'
import { resources, resourceNames } from '../sim/core'
import type { Resource } from '../sim/types'
import type { Save } from '../worker/types'
import { colors, goods, date, names, FlagName, unitCredits } from './common'
import './markets.css'

import { creditAmount as fmt } from './credits'
const signed = (v: number) => (
  <b style={{ color: v >= 0 ? '#76e8bb' : '#ff9796' }}>
    {v > 0 ? '+' : ''}
    {fmt(v)}
  </b>
)
function PriceHistory({
  save,
  body,
  r,
}: {
  save: Save
  body: string
  r: Resource
}) {
  const { world, series } = save
  const day = world.markets?.[body]?.day
  const { days, lines } = useMemo(() => {
    const rate = world.usdPerCr ?? 1
    const money = (n?: number) => (n == null ? null : n * rate)
    const i = resources.indexOf(r)
    const ids = body === 'earth' ? [body] : [body, 'earth']
    const points = save.annualView
      ? series.filter((s) => s.prices?.[body])
      : day == null
        ? []
        : series.filter((s) => s.prices?.[body] && s.day < day)
    const days = points.map((s) => s.day)
    if (!save.annualView && day != null) days.push(day)
    return {
      days,
      lines: ids.map<Line>((id, k) => ({
        key: id,
        name: names[id],
        label: names[id] + (k ? '（比較）' : ''),
        color: k ? '#91a7c0' : colors[r],
        emphasis: ids.length > 1 ? (k ? 'other' : 'main') : undefined,
        values: [
          ...points.map((s) => money(s.prices?.[id]?.[i])),
          ...(!save.annualView && day != null
            ? [money(world.markets?.[id]?.prices[r])]
            : []),
        ],
      })),
    }
  }, [world, series, body, r, day, save.annualView])
  return (
    <LineChart
      title={resourceNames[r] + 'の単価推移'}
      unit="Cr / 単位"
      days={days}
      lines={lines}
      format={(n) => fmt(n) + ' Cr'}
      close
      waiting="2年分の市場記録から価格推移を表示します。"
    />
  )
}
type Props = {
  save: Save
  body: string
  openBase: (id: string) => void
  openShip: (id: string) => void
}
export function Markets({ save, body, openBase, openShip }: Props) {
  const w = save.world,
    rate = w.usdPerCr ?? 1,
    markets = w.markets ?? {}
  const transactions = w.transactions?.filter(
    (t) => t.from === body || t.to === body,
  )
  const deals = usePages([...(transactions ?? [])].reverse(), '取引履歴')
  const m = markets[body]
  const bases = useMemo(
    () =>
      Object.values(w.bases).filter(
        (b) => b.bodyId === body && b.status !== 'abandoned',
      ),
    [w, body],
  )
  const ships = Object.values(w.ships).filter(
    (s) =>
      (s.quote || s.contract) &&
      s.route &&
      (s.route.from === body ||
        s.route.to === body ||
        s.parcels?.some((p) => p.stop?.route.to === body) ||
        (s.contract?.loadedDay != null &&
          s.originId &&
          w.bases[s.originId]?.bodyId === body)),
  )
  const voyages = usePages(ships, '交易便')
  if (!m) return <p className="an-note">取引可能な市場がありません。</p>
  return (
    <ProductView key={body} world={w} bases={bases} openBase={openBase}>
      {(pick) => (
        <div className="markets">
          <Part name="相場">
            <div className="an-tools">
              <strong>基礎5品目の市場</strong>
              <span>30日ごとに更新　／　単価は Cr（ゲーム内通貨）</span>
              <time>{date(m.day)}</time>
            </div>
            <div className="an-scroll">
              <table>
                <thead>
                  <tr>
                    <th>資源</th>
                    <th>単価</th>
                    <th>うち輸送費</th>
                    <th>供給原価</th>
                    <th>供給見込</th>
                    <th>需要見込</th>
                    <th>地球比</th>
                  </tr>
                </thead>
                <tbody>
                  {resources.map((k) => {
                    const Icon = goods[k],
                      earth = markets.earth?.prices[k],
                      freight =
                        m.freight?.[k] == null ? undefined : m.freight[k] * rate
                    return (
                      <tr key={k} onClick={() => pick(resources.indexOf(k))}>
                        <td>
                          <button>
                            <Icon size={15} color={colors[k]} />{' '}
                            {resourceNames[k]}
                          </button>
                        </td>
                        <td>{unitCredits(m.prices[k], rate)}</td>
                        <td>
                          {freight == null ? '―' : unitCredits(freight, 1)}
                        </td>
                        <td>
                          {m.unitCost?.[k] == null ||
                          !m.demand[k] ||
                          !m.supply[k]
                            ? '―'
                            : unitCredits(m.unitCost[k], rate)}
                        </td>
                        <td>{fmt(m.supply[k])}</td>
                        <td>{fmt(m.demand[k])}</td>
                        <td>
                          {earth
                            ? (m.prices[k] / earth).toFixed(2) + ' 倍'
                            : '—'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <Note>
              資源を選ぶと生産国の割合と原価の内訳を表示します。品目全体の原価と採算は「資源」、価格の推移は「統計」にあります。供給原価は利用可能な在庫と今後90日間の余剰生産分を合わせた平均原価です。市場では供給原価と基準単価をもとに需給や競争を反映し、直接輸送費を一度だけ加えます。需要は目標備蓄と90日分の不足から算出します。
            </Note>
          </Part>
          <Part name="交易便">
            <h3>
              {names[body]}発着の交易便　<span>予定利益</span>
            </h3>
            {voyages.pager}
            {ships.length ? (
              <table>
                <thead>
                  <tr>
                    {[
                      '船名',
                      '航路',
                      '品目',
                      '仕入',
                      '運航・償却等',
                      '売上予想',
                      '利益予想（Cr）',
                    ].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {voyages.rows.map((s) => {
                    const c = s.contract
                    const next = s.parcels?.find((p) => p.stop)
                    const parcels = (s.parcels ?? []).map((p) => p.contract)
                    // Everything in the hold, the parcels included
                    const q = {
                      procurement: s.quote?.procurement ?? 0,
                      cost: s.quote?.cost ?? 0,
                      revenue: s.quote?.revenue ?? 0,
                      net: s.quote?.net ?? 0,
                    }
                    for (const x of c ? [c, ...parcels] : parcels) {
                      const revenue =
                        x.quantity *
                        x.unitPrice *
                        retention(
                          x.item,
                          (next?.contract === x
                            ? next.stop!.route.arrive
                            : s.route!.arrive) -
                            (x.loadedDay ?? s.route!.depart),
                        )
                      q.procurement += x.procurement ?? 0
                      q.cost += x.cost
                      q.revenue += revenue
                      q.net += revenue - x.cost
                    }
                    const item = c
                      ? products[c.item].name
                      : resourceNames[s.quote!.resource]
                    return (
                      <tr key={s.id} onClick={() => openShip(s.id)}>
                        <td>
                          <button>{s.name}</button>
                        </td>
                        <td>
                          {names[s.route!.from]} → {names[s.route!.to]}
                          {next?.stop &&
                            ' → ' +
                              (w.bases[next.stop.targetId]?.name ??
                                names[next.stop.route.to])}
                        </td>
                        <td>
                          {item}
                          {!!parcels.length && ` ほか${parcels.length}件`}
                        </td>
                        <td>{fmt(q.procurement * rate)}</td>
                        <td>{fmt((q.cost - q.procurement) * rate)}</td>
                        <td>{fmt(q.revenue * rate)}</td>
                        <td>{signed(q.net * rate)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            ) : (
              <p className="an-note">
                現在、出航待ち・航行中の交易便はありません。
              </p>
            )}
            <h3>
              取引履歴　<span>基礎5品目の交易便・直近40件</span>
            </h3>
            {deals.pager}
            {transactions?.length ? (
              <table>
                <thead>
                  <tr>
                    {[
                      '精算日',
                      '勢力',
                      '航路',
                      '品目',
                      '受取量',
                      '予定利益',
                      '確定損益（Cr）',
                    ].map((h) => (
                      <th key={h}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {deals.rows.map((t, i) => (
                    <tr key={i}>
                      <td>{date(t.day)}</td>
                      <td>
                        <FlagName f={w.factions[t.owner]} />
                      </td>
                      <td>
                        {names[t.from]} → {names[t.to]}
                      </td>
                      <td>{resourceNames[t.resource]}</td>
                      <td>{fmt(t.quantity)}</td>
                      <td>{fmt(t.forecast * rate)}</td>
                      <td>{signed(t.net * rate)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="an-note">
                取引が完了すると、出航時の予想と到着時の損益を比較できます。
              </p>
            )}
          </Part>
        </div>
      )}
    </ProductView>
  )
}

export function MarketHistory({ save, body }: Pick<Props, 'save' | 'body'>) {
  const [r, pick] = useState<Resource>('water')
  const markets = save.world.markets
  if (!markets?.[body])
    return <p className="an-note">この天体の市場記録はありません。</p>
  return (
    <>
      <div className="an-tools">
        <div className="an-switch">
          {resources.map((k) => (
            <button key={k} aria-pressed={r === k} onClick={() => pick(k)}>
              {resourceNames[k]}
            </button>
          ))}
        </div>
      </div>
      <section className="marketTrend" aria-label="現地の資源価格推移">
        <PriceHistory save={save} body={body} r={r} />
      </section>
    </>
  )
}
