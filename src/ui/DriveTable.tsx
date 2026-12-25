import type { Faction } from '../sim/types'
import { boost, cruise } from '../orbit/drive'
export function DriveTable({
  tech,
  tier,
}: {
  tech: Faction['tech']
  tier: number
}) {
  const high = boost[tier - 1],
    low = cruise[tier - 2]
  return (
    <>
      <h4>推進機関の比較 · 時代 {tier}</h4>
      <small>
        出航質量1 t
        当たりのゲーム内設定。高推力は速達・旅客、電気推進は長距離貨物が候補です。
      </small>
      <table style={{ width: '100%', fontSize: '12px', whiteSpace: 'normal' }}>
        <thead>
          <tr>
            <th>方式</th>
            <th>{high.name}</th>
            {low && <th>{low.name}</th>}
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>現実の方式</td>
            <td>{tier === 1 ? '実証済み' : tier === 2 ? '開発中' : '構想'}</td>
            {low && (
              <td>
                {tier === 2 ? '実証済み' : tier === 3 ? '開発中' : '構想'}
              </td>
            )}
          </tr>
          <tr>
            <td>国内設計</td>
            <td>{tech.propulsion >= tier ? '実用化' : '未取得'}</td>
            {low && (
              <td>
                {Math.min(tech.energy, tech.shipbuilding) >= tier
                  ? '実用化'
                  : '未取得'}
              </td>
            )}
          </tr>
          <tr>
            <td>推力 N</td>
            <td>{high.thrust}</td>
            {low && <td>{low.thrust}</td>}
          </tr>
          <tr>
            <td>
              <span className="rsTerm" tabIndex={0}>
                比推力 秒
                <span role="tooltip">
                  噴射速度を標準重力加速度で割った値。同じ推進剤質量で得られる力積の目安です。
                </span>
              </span>
            </td>
            <td>{Math.round((high.exhaust * 1000) / 9.80665)}</td>
            {low && <td>{Math.round((low.exhaust * 1000) / 9.80665)}</td>}
          </tr>
          <tr>
            <td>機関 kg</td>
            <td>{high.mass}</td>
            {low && <td>{low.mass}</td>}
          </tr>
          <tr>
            <td>電源 kW</td>
            <td>—</td>
            {low && <td>{low.power}</td>}
          </tr>
          <tr>
            <td>排熱 kW</td>
            <td>—</td>
            {low && <td>{low.heat}</td>}
          </tr>
        </tbody>
      </table>
      <small>
        高推力は瞬間噴射で近似。
        {low && (
          <>
            電気推進には発電・蓄電と造船の両方が時代 {tier} 以上必要です。
            {low.solar && '太陽電池出力は太陽から離れるほど低下します。'}
          </>
        )}
      </small>
    </>
  )
}
