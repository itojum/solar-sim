import { usePages } from './Pages'
import { Part } from './Part'
import { Note } from './Note'
import { creditAmount, percentPoints } from './credits'
import { useState } from 'react'
import type { World } from '../sim/types'
import { products } from '../sim/products'
import { hulls } from '../sim/freighter'
import { date, names } from './common'
import { Combo } from './Combo'
import './freightReport.css'

const number = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 2 })
const pct = (n: number) => percentPoints(n * 100)
const legs = { outbound: '往路', backhaul: '帰り荷', empty: '空荷回航' }
export function FreightReport({ w }: { w: World }) {
  const rate = w.usdPerCr ?? 1
  const [owner, setOwner] = useState('')
  const [kind, setKind] = useState('')
  const history = (w.freightHistory ?? []).filter(
    (r) => !owner || r.owner === owner,
  )
  const list = history.filter((r) => !kind || r.kind === kind).reverse()
  const { rows, pager } = usePages(list, '運航記録', owner + kind)
  const out = history.filter((r) => r.kind === 'outbound')
  const reused = out.filter((r) => (r.voyage ?? 1) > 1)
  const returning = history.filter((r) => r.kind !== 'outbound')
  const loaded = returning.filter((r) => r.kind === 'backhaul')
  const avg = (rows: typeof history) =>
    rows.length
      ? pct(rows.reduce((n, r) => n + r.utilization, 0) / rows.length)
      : '―'
  return (
    <>
      <Part name="運航記録">
        <div className="an-tools">
          <Combo
            value={owner}
            aria-label="運航国"
            onChange={(e) => setOwner(e.target.value)}
          >
            <option value="">すべての運航国</option>
            {Object.values(w.factions).map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </Combo>
          <span>全体の直近200区間から集計</span>
        </div>
        {!owner && w.transshipments && (
          <p>
            積み替え（全期間）　手配 {w.transshipments.started} 件・うち船間{' '}
            {w.transshipments.ships} 件・納品 {w.transshipments.delivered}{' '}
            件・未納 {w.transshipments.lost} 件・輸送中{' '}
            {w.transshipments.started -
              w.transshipments.delivered -
              w.transshipments.lost}{' '}
            件
          </p>
        )}
        <div className="freightTotals">
          {[
            ['運航区間', history.length + ' 件'],
            ['平均積載率', avg(history)],
            [
              '往路の船体再利用率',
              out.length ? pct(reused.length / out.length) : '―',
            ],
            [
              '復路費の回収',
              creditAmount(
                loaded.reduce((n, r) => n + (r.sharedCr ?? 0), 0) * rate,
              ) + ' Cr',
            ],
            ['帰り荷あり', loaded.length + ' / ' + returning.length + ' 便'],
            ['復路の平均積載率', avg(returning)],
          ].map(([label, value]) => (
            <div key={label}>
              {label}
              <b>{value}</b>
            </div>
          ))}
        </div>
        <div className="an-tools">
          <div className="an-switch">
            {Object.entries({ '': 'すべて', ...legs }).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setKind(key)}
                aria-pressed={kind === key}
              >
                {label}
              </button>
            ))}
          </div>
          {pager}
        </div>
        {list.length ? (
          <div className="an-scroll freightLog">
            <table>
              <thead>
                <tr>
                  {[
                    '記録日',
                    '船名・船級',
                    '運航国',
                    '区間',
                    '発着地',
                    '積載率',
                    'Δv',
                    '到着時の健全度',
                    '累計航行日数・Δv',
                    '整備用金属累計（Cr）',
                    '荷受実績',
                    '売り手の損益（Cr）',
                    '復路費の分担（Cr）',
                  ].map((label) => (
                    <th key={label}>{label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id + r.kind + r.day}>
                    <td>{date(r.day)}</td>
                    <td>
                      {r.name}
                      <small>
                        {r.className} · {r.hullId ?? r.id} · 第{r.voyage ?? 1}
                        往復
                      </small>
                    </td>
                    <td>{w.factions[r.owner]?.name ?? r.owner}</td>
                    <td>
                      {legs[r.kind]}
                      {r.relay && <small>{r.relay}</small>}
                      {!r.arrived && <small className="loss">遭難</small>}
                    </td>
                    <td>
                      {names[r.from]} → {names[r.to]}
                    </td>
                    <td>{pct(r.utilization)}</td>
                    <td>{r.dv.toFixed(2)} km/s</td>
                    <td className={(r.usage?.wear ?? 0) > 0.8 ? 'loss' : ''}>
                      {r.usage ? pct(1 - r.usage.wear) : '―'}
                    </td>
                    <td>
                      {r.usage ? (
                        <>
                          {number.format(r.usage.days)} 日
                          <small>{number.format(r.usage.dv)} km/s</small>
                        </>
                      ) : (
                        '―'
                      )}
                    </td>
                    <td>
                      {r.usage
                        ? creditAmount(r.usage.maintenanceCr * rate)
                        : '―'}
                    </td>
                    <td>
                      {r.item != null
                        ? products[r.item].name +
                          ' ' +
                          creditAmount(r.received ?? 0)
                        : r.kind === 'empty'
                          ? '空荷'
                          : !r.arrived
                            ? '―'
                            : '補給便'}
                    </td>
                    <td className={(r.profit ?? 0) < 0 ? 'loss' : ''}>
                      {r.profit == null ? '―' : creditAmount(r.profit * rate)}
                      {r.seller && r.seller !== r.owner && (
                        <small>{w.factions[r.seller]?.name}</small>
                      )}
                    </td>
                    <td>
                      {r.sharedCr ? creditAmount(r.sharedCr * rate) : '―'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="an-note">
            該当する運航記録がありません。貨物船が到着または遭難した時点で記録されます。
          </p>
        )}
        <Note>
          積載率は重量と容積のうち高い方を採用。遭難した便も出航時の積載率で集計します。同じ船の往復は船名の下の識別番号で確認できます。売買損益は取引がある区間のみ表示します。空荷で帰る費用は往路で確保します。帰り荷がある場合は積載率と採算に応じて売り手が費用の一部を負担し、運航国が同額を回収します。
        </Note>
      </Part>
      <Part name="船級">
        <table>
          <thead>
            <tr>
              <th>船級</th>
              <th>必要な造船技術</th>
              <th>重量上限</th>
              <th>容積上限</th>
            </tr>
          </thead>
          <tbody>
            {hulls.map((h) => (
              <tr key={h.className}>
                <td>{h.className}</td>
                <td>Lv.{h.level}</td>
                <td>{number.format(h.maxMass)}</td>
                <td>{number.format(h.maxVolume)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <Note>
          重量・容積は品目ごとの相対単位です。船の建造・回航と母港の在庫は「定期航路・造船」で確認できます。復路も同じ船の上限が適用されます。帰港した船は同じ母港で再利用できます。船体は発着と航行日数、消費Δvに応じて劣化します。建造時の造船技術、航法技術、母港が負担する整備費で劣化が緩やかになります。健全度が下がると整備に必要な金属と電力が増え、近距離でも安全に往復できなくなると退役します。
        </Note>
      </Part>
    </>
  )
}
