import { useState } from 'react'
import { baseIndex, onSurface, regionKey } from '../sim/baseIndex'
import { products } from '../sim/products'
import { onHand } from '../sim/region'
import { marketFields } from '../sim/regionalStats'
import type { Base, World } from '../sim/types'
import type { Save } from '../worker/types'
import { Combo } from './Combo'
import { names, planets, unitCredits } from './common'
import { creditAmount, fineAmount, headcount } from './credits'
import { LineChart } from './LineChart'
import { MetricPicker } from './MetricPicker'
import { Note } from './Note'
import { usePages } from './Pages'

const flowLabels = ['注文量', '未納量', '代替調達', '地上輸出', '生産用の不足']
const metrics = ['GDP', '輸出入', ...flowLabels]
const indicators = ['名目GDP', '実質GDP', '輸出', '輸入', ...flowLabels]

function History({ save, id, body }: { save: Save; id: string; body: string }) {
  const [metric, setMetric] = useState(0)
  const samples = save.series.filter((s) => s.closing)
  const rate = save.world.usdPerCr ?? 1
  const columns = metric === 0 ? [0, 1] : metric === 1 ? [2, 3] : [metric + 2]
  return (
    <>
      <LineChart
        title={names[body] + 'の' + metrics[metric] + '推移'}
        days={samples.map((s) => s.day)}
        unit={metric < 2 ? '年換算・Cr' : '30日・基準価格換算・Cr'}
        lines={columns.map((i, j) => ({
          key: String(i),
          name: indicators[i],
          label: indicators[i],
          color: j ? '#f5ca75' : '#5bd9ff',
          values: samples.map((s) => {
            const v = s.regions?.[id]?.[i]
            return v == null ? null : v * rate
          }),
        }))}
        format={(v) => creditAmount(v) + ' Cr'}
        waiting="この地域の決算記録が2点以上そろうと推移を表示します。"
        tools={
          <MetricPicker labels={metrics} value={metric} onChange={setMetric} />
        }
      />
      <p className="an-note">
        決算時の所属に基づく直近最大12期平均。10年より前は年1点です。地域の記録がない期間は空白になります。
        {metric < 2
          ? '軌道拠点とサービスを含みます。'
          : '地上取引の品目別数量に共通の基準単価を掛けて合計した比較用の金額です。'}
      </p>
    </>
  )
}

type Props = {
  save: Save
  nation: string
  body: string
  history: boolean
  goBody: (id: string) => void
  goBase: (id: string) => void
}
export function RegionalMarket({
  save,
  nation,
  body,
  history,
  goBody,
  goBase,
}: Props) {
  const w = save.world
  const { byOwner, byRegion } = baseIndex(w)
  const available = new Set<string>()
  for (const b of byOwner.get(nation) ?? [])
    if (b.status !== 'abandoned') available.add(b.bodyId)
  if (history) {
    for (const candidate of planets) {
      if (available.has(candidate)) continue
      const id = regionKey(nation, candidate)
      if (save.series.some((s) => s.regions?.[id])) available.add(candidate)
    }
  }
  const target = available.has(body) ? body : available.values().next().value
  if (!target)
    return <p className="an-note">この国の地域市場の記録がありません。</p>
  const key = regionKey(nation, target)
  const sites = (byRegion.get(key) ?? []).filter(
    (b) => b.status !== 'abandoned',
  )
  return (
    <>
      <div className="an-tools">
        <label>
          地域市場
          <Combo
            aria-label="地域市場の天体"
            value={target}
            onChange={(e) => goBody(e.target.value)}
          >
            {[...available].map((id) => (
              <option key={id} value={id}>
                {names[id]}
              </option>
            ))}
          </Combo>
        </label>
        <strong>
          {w.factions[nation].name} ・ {names[target]}
        </strong>
      </div>
      {history ? (
        <History save={save} id={key} body={target} />
      ) : save.regionDetail !== key && (!w.ground || save.regionDetail) ? (
        <p className="an-note" role="status">
          地域の取引を読み込んでいます。
        </p>
      ) : (
        <MarketDetails key={key} sites={sites} w={w} goBase={goBase} />
      )}
    </>
  )
}

function MarketDetails({
  sites,
  w,
  goBase,
}: {
  sites: Base[]
  w: World
  goBase: Props['goBase']
}) {
  const rate = w.usdPerCr ?? 1
  const surface = sites.filter(onSurface)
  const policy = w.regionalPolicy?.byOwner[sites[0]?.ownerId]
  const restricted = products.filter((_, i) => policy?.restricted[i])
  const destinations = new Set(surface.map((b) => b.id))
  const inbound = products.map(() => 0)
  for (const load of w.ground?.transit ?? []) {
    if (destinations.has(load.to))
      for (const lot of load.items) inbound[lot.item] += lot.quantity
  }
  const rows = products.map((p, i) => ({
    i,
    name: p.name,
    held: onHand(surface, i),
    inbound: inbound[i],
    flows: marketFields.map((k) =>
      surface.reduce((n, b) => n + (w.ground?.flows[b.id]?.[k][i] ?? 0), 0),
    ),
  }))
  rows.sort(
    (a, b) =>
      b.flows[1] * products[b.i].price - a.flows[1] * products[a.i].price ||
      a.i - b.i,
  )
  const [item, setItem] = useState(rows[0].i)
  const goods = usePages(rows, '地上取引')
  const places = usePages(sites, '拠点別の持ち分')
  return (
    <>
      <div className="an-stocks">
        <div>
          <span>居住人口</span>
          <b>{headcount(sites.reduce((n, b) => n + b.population, 0))}</b>
        </div>
        {(['gdp', 'real', 'exports', 'imports'] as const).map((key, i) => (
          <div key={key}>
            <span>{indicators[i]} / 年</span>
            <b>
              {creditAmount(
                rate * sites.reduce((n, b) => n + (b.accounts?.[key] ?? 0), 0),
              )}{' '}
              Cr
            </b>
          </div>
        ))}
      </div>
      {policy && (
        <p className="an-note">
          <strong>全国の供給政策（最新決算）</strong>　
          <strong>戦略備蓄の参考額</strong>{' '}
          {creditAmount(policy.heldValue * rate)} Cr　
          <strong>国内運賃補助</strong> {creditAmount(policy.relief * rate)}{' '}
          Cr　<strong>輸出制限</strong>{' '}
          {restricted.length
            ? restricted.map((p) => p.name).join('・')
            : 'なし'}
        </p>
      )}
      {surface.length ? (
        <>
          <h3>
            地上の共有在庫と取引　<span>品目別の数量</span>
          </h3>
          <p className="an-note">
            在庫と入荷予定は現在の量。取引は30日あたり。未納量を共通の基準価格で換算し、大きい順に表示します。
          </p>
          {goods.pager}
          <div className="an-scroll">
            <table>
              <thead>
                <tr>
                  {['品目', '地上在庫', '入荷予定', ...flowLabels].map(
                    (label) => (
                      <th key={label}>{label}</th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {goods.rows.map((row) => (
                  <tr
                    key={row.i}
                    className={item === row.i ? 'an-current' : undefined}
                  >
                    <td>
                      <button
                        aria-pressed={item === row.i}
                        onClick={() => setItem(row.i)}
                      >
                        {row.name}
                      </button>
                    </td>
                    <td>{fineAmount(row.held)}</td>
                    <td>{fineAmount(row.inbound)}</td>
                    {row.flows.map((v, j) => (
                      <td key={j}>{w.ground ? fineAmount(v) : '―'}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Note>
            地上在庫には各拠点の持ち分を一度ずつ含めます。入荷予定は地上輸送中の出荷量です。減耗や受入制限で到着量が減る場合があります。地上輸出は国外へ出荷した量で、上の輸出額には宇宙航路やサービスも含みます。生産用の不足は次の生産に向けた原料不足の見込みです。輸出が原因とは限りません。
          </Note>
        </>
      ) : (
        <p className="an-note">
          軌道上の拠点のみです。地上の共有在庫はありません。
        </p>
      )}
      <div className="an-tools">
        <strong>拠点別の持ち分</strong>
        <label>
          品目
          <Combo
            aria-label="拠点別の持ち分を調べる品目"
            value={item}
            onChange={(e) => setItem(Number(e.target.value))}
          >
            {products.map((p, i) => (
              <option key={i} value={i}>
                {p.name}
              </option>
            ))}
          </Combo>
        </label>
      </div>
      {places.pager}
      <div className="an-scroll">
        <table>
          <thead>
            <tr>
              {[
                '拠点',
                '保管場所',
                '在庫',
                'うち転売用',
                '現地単価（Cr）',
                '生産量',
                '使用量',
                '未納量',
                '生産用の不足',
              ].map((label) => (
                <th key={label}>{label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {places.rows.map((b) => (
              <tr key={b.id}>
                <td>
                  <button onClick={() => goBase(b.id)}>{b.name}</button>
                </td>
                <td>{onSurface(b) ? '地上' : '軌道上'}</td>
                <td>{fineAmount(onHand([b], item))}</td>
                <td>
                  {fineAmount(
                    Math.min(
                      onHand([b], item),
                      w.resale?.[b.id]?.[item]?.quantity ?? 0,
                    ),
                  )}
                </td>
                <td>
                  {b.plant ? unitCredits(b.plant.price[item], rate) : '―'}
                </td>
                <td>{fineAmount(b.plant?.made[item])}</td>
                <td>{fineAmount(b.plant?.used[item])}</td>
                {(['unmet', 'curtailed'] as const).map((k) => (
                  <td key={k}>
                    {onSurface(b) && w.ground
                      ? fineAmount(w.ground.flows[b.id]?.[k][item] ?? 0)
                      : '―'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="an-note">
        現在の所属で集計。上段の人口・GDP・輸出入には軌道上の拠点も含みます。地上と軌道の間の移動には船が必要です。
      </p>
    </>
  )
}
