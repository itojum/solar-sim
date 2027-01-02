import { deploymentFor } from '../sim/warOrders'
import { splitText } from './FareShares'
import { boost, cruise } from '../orbit/drive'
import { creditAmount } from './credits'
import { Combo } from './Combo'
import { products } from '../sim/products'
import { FleetCost } from './Costs'
import { closestSolarAU } from '../orbit'
import { voyageRisk } from '../sim/voyage'
import { useEffect, useRef, useState } from 'react'
import {
  Boxes,
  UsersRound,
  Compass,
  ChevronLeft,
  Crosshair,
  Rocket,
  Satellite,
  Swords,
} from 'lucide-react'
import {
  position,
  routePosition,
  isLocal,
  systemOf,
  type Route,
} from '../orbit'
import { bodyNames, resourceNames, resources } from '../sim/core'
import type { World, Ship } from '../sim/types'
import { unitCredits, amount, date, FlagName, names, planets } from './common'
import './fleet.css'

type Props = {
  renderDay?: number
  w: World
  shipId: string
  openShip: (id: string) => void
  closeUp: () => void
  clear: () => void
}

function DriveDetails({ level, route }: { level: number; route?: Route }) {
  const leg = route?.cruise
  const d = leg ? cruise[leg.level - 2] : boost[level - 1]
  return (
    <>
      <div className="pair">
        {leg ? '低推力航行' : '高推力機関'}
        <b>{d.name}</b>
      </div>
      <div
        className="pair"
        title="推力は出発時の船体総質量1トン当たり。比推力は噴射速度を標準重力加速度で割った値です。"
      >
        推力・比推力
        <b>
          {d.thrust.toLocaleString('ja-JP')} N/t ・{' '}
          {Math.round((d.exhaust * 1000) / 9.80665)} 秒
        </b>
      </div>
      {leg && (
        <>
          <div
            className="pair"
            title="1トン当たりの電気推進への最大入力と設備容量。"
          >
            電力ピーク
            <b>
              {leg.peakPower.toFixed(1)} / {d.power} kW/t
            </b>
          </div>
          <div
            className="pair"
            title="排熱の上限と、電源・放熱器を含む機関の質量。"
          >
            排熱・機関質量
            <b>
              {d.heat} kW/t ・ {d.mass} kg/t
            </b>
          </div>
          <div
            className="pair"
            title="低推力区間の推進剤消費分。離陸用の燃料を除きます。"
          >
            推進剤質量比<b>{(100 * leg.fuel).toFixed(1)}%</b>
          </div>
          <div className="pair">
            離陸・帰路用<b>{boost[level - 1].name}</b>
          </div>
        </>
      )}
    </>
  )
}

const missions = {
  cargo: { icon: Boxes, label: '物資輸送' },
  colony: { icon: Rocket, label: '移民・開拓' },
  warship: { icon: Swords, label: '軍事遠征' },
}

export function mission(s: Ship) {
  if (s.delivery) return { icon: Boxes, label: '購入・配備回航' }
  if (s.evacuation) return { icon: UsersRound, label: '避難' }
  if (s.travel)
    return {
      icon: s.travel === 'migration' ? UsersRound : Compass,
      label:
        s.travel === 'migration'
          ? '移住'
          : s.travel === 'tour'
            ? '観光'
            : '旅行から帰還',
    }
  if (s.freighter?.leg === 'empty') return { icon: Boxes, label: '空荷回航' }
  if (s.freighter?.leg === 'backhaul') return { icon: Boxes, label: '帰り荷' }
  const standard = missions[s.kind]
  return {
    ...standard,
    label: s.returning
      ? '遠征から帰還'
      : s.trade
        ? '交易'
        : s.unmanned
          ? '無人採掘'
          : standard.label,
  }
}
export function idleStatus(s: Ship) {
  if (s.waitingFuel != null) return '給油待ち'
  if (s.returning || s.travel === 'return') return '帰路待機中'
  if (s.stayUntil) return '観光滞在中'
  return s.kind === 'warship' ? '封鎖中' : '停泊中'
}
function stage(s: Ship, day: number) {
  return !s.route ? 2 : day < s.route.depart ? 1 : 0
}

function progress(route: Route, day: number) {
  const elapsed = Math.max(0, day - route.depart)
  return Math.min(
    100,
    (100 * elapsed) / Math.max(1, route.arrive - route.depart),
  )
}

function flightName(s: Ship) {
  const r = s.route
  if (!r) return names[s.bodyId] + '軌道上'
  if (r.from === r.to) return names[r.from] + '周辺の近距離航行'
  return names[r.from] + '発　' + names[r.to] + '行き'
}

// Compare uncompressed heliocentric coordinates. The destination will move before arrival.
function distanceToIntercept(r: Route, day: number) {
  const here =
    day < r.depart
      ? position(r.from, day)
      : routePosition(r, Math.min(day, r.arrive))
  const end = position(r.to, r.arrive)
  if (isLocal(r.from, r.to)) {
    const parent = systemOf(r.from),
      origin = position(parent, Math.min(day, r.arrive)),
      destination = position(parent, r.arrive)
    return (
      Math.hypot(
        ...here.map((v, i) => v - origin[i] - (end[i] - destination[i])),
      ) * 149597870.7
    )
  }
  return (
    Math.hypot(here[0] - end[0], here[1] - end[1], here[2] - end[2]) *
    149597870.7
  )
}

function duration(days: number) {
  const hours = Math.max(0, Math.round(days * 24))
  return (
    (hours >= 24 ? Math.floor(hours / 24) + '日' : '') +
    (hours < 24 || hours % 24 ? (hours % 24) + '時間' : '')
  )
}
function Flight({ r, day, color }: { r: Route; day: number; color: string }) {
  const percent = progress(r, day)
  const closest = closestSolarAU(r)
  return (
    <div className="fp-flight">
      <div className="fp-line">
        <span>飛行時間の経過率</span>
        <strong style={{ color }}>{percent.toFixed(1)}%</strong>
      </div>
      <div
        className="meter"
        role="progressbar"
        aria-label="飛行時間の経過率"
        aria-valuenow={Number(percent.toFixed(1))}
      >
        <i style={{ width: percent + '%', background: color }} />
      </div>
      <div className="fp-line">
        <span>
          {day < r.depart
            ? '出航まであと' + duration(r.depart - day)
            : '経過 ' + duration(day - r.depart)}
        </span>
        <b>
          {day >= r.arrive
            ? '入港待ち'
            : '到着まであと' + duration(r.arrive - day)}
        </b>
      </div>
      {r.from !== r.to && (
        <div
          className="fp-line"
          title="現在地と到着点の直線距離。同じ惑星圏では親天体を基準に計算します。"
        >
          <span>到着点までの直線距離</span>
          <b>{amount(distanceToIntercept(r, day))} km</b>
        </div>
      )}
      <div
        className="fp-line"
        title="投影図では太陽に重なる場合があります。実際の航路は3次元で判定します。"
      >
        <span>太陽中心への最接近</span>
        <b>
          {closest.toFixed(3)} AU
        </b>
      </div>
      <div className="fp-line">
        <span>出航 {date(r.depart)}</span>
        <span>到着 {date(r.arrive)}</span>
      </div>
    </div>
  )
}

function Selected({
  w,
  renderDay = w.day,
  ship,
  closeUp,
  clear,
}: Pick<Props, 'w' | 'renderDay' | 'closeUp' | 'clear'> & { ship: Ship }) {
  const rate = w.usdPerCr ?? 1
  const f = w.factions[ship.ownerId]
  const target = ship.targetId && w.bases[ship.targetId]
  const war = deploymentFor(w, ship.id)
  const order = war?.campaign?.orders.find(o=>o.ship===ship.id)
  const { icon: Icon, label } = mission(ship)
  return (
    <section className="fp-selected">
      <button className="return" onClick={clear}>
        <ChevronLeft />
        艦隊一覧に戻る
      </button>
      <h3>
        <Icon style={{ color: f.color }} />
        {ship.name}
      </h3>
      <div className="fp-line">
        <FlagName f={f} />
        <span>{label}</span>
      </div>
      <div className="fp-line fp-route">
        <b>{flightName(ship)}</b>
        <span>
          {ship.readyDay != null && ship.readyDay > w.day
            ? '建造中'
            : ship.route
              ? w.day < ship.route.depart
                ? '出航待ち'
                : w.day >= ship.route.arrive
                  ? '入港待ち'
                  : '航行中'
              : idleStatus(ship)}
        </span>
      </div>
      {ship.passengerHomeId && w.bases[ship.passengerHomeId] && (
        <div className="pair">
          移住元
          <b>{w.bases[ship.passengerHomeId].name}</b>
        </div>
      )}
      {ship.originId && w.bases[ship.originId] && (
        <div className="pair">
          {ship.returning || ship.travel === 'return' ? '母港' : '出発拠点'}
          <b>{w.bases[ship.originId].name}</b>
        </div>
      )}
      {ship.engine && <DriveDetails level={ship.engine} route={ship.route} />}
      {ship.freighter?.refuel && (
        <>
          <div className="pair">
            {ship.freighter.refuel.loaded ? '給油済み' : '給油予定地'}
            <b>{w.bases[ship.freighter.refuel.port]?.name ?? '記録なし'}</b>
          </div>
          <div className="pair">
            デポ予約量・料金
            <b>
              {creditAmount(ship.freighter.refuel.gross)} ・{' '}
              {creditAmount(ship.freighter.refuel.price * rate)} Cr
            </b>
          </div>
          {ship.waitingFuel != null && (
            <div className="pair">
              給油待機<b>{Math.floor(w.day - ship.waitingFuel)}日</b>
            </div>
          )}
        </>
      )}
      {ship.freighter?.leg === 'outbound' && (
        <div
          className="pair"
          title="空荷回航に必要な燃料。給油予約分を含み、帰り荷分は現地で追加調達します。"
        >
          復路の必要燃料<b>{creditAmount(ship.freighter.reserve.fuel)}</b>
        </div>
      )}
      {ship.freighter && (
        <div
          className="pair"
          title="往復を終えて母港の造船所で整備または機関換装を検討します。"
        >
          整備拠点<b>{w.bases[ship.freighter.home]?.name ?? '母港喪失'}</b>
        </div>
      )}
      {ship.returnRoute && ship.waitingFuel == null && (
        <div className="pair">
          帰着予定<b>{date(ship.returnRoute.arrive)}</b>
        </div>
      )}
      {ship.stayUntil && (
        <div className="pair">
          帰路出発予定<b>{date(ship.stayUntil)}</b>
        </div>
      )}
      {ship.readyDay != null && ship.readyDay > w.day && (
        <div className="pair">
          完成予定<b>{date(ship.readyDay)}</b>
        </div>
      )}
      {ship.delivery && (
        <>
          <div className="pair">
            船体番号<b>{ship.delivery.hull.hullId}</b>
          </div>
          <div className="pair">
            船級<b>{ship.delivery.hull.className}</b>
          </div>
          <div className="pair">
            取引額
            <b>
              {ship.delivery.priceCr
                ? creditAmount(ship.delivery.priceCr * rate) + ' Cr'
                : '国内配備'}
            </b>
          </div>
        </>
      )}
      <FleetCost ship={ship} rate={rate} />
      {ship.route && <Flight r={ship.route} day={renderDay} color={f.color} />}
      <button className="outline" onClick={closeUp}>
        <Crosshair />
        艦隊を観察
      </button>
      {target && (
        <div className="pair">
          {war
            ? '作戦目標'
            : ship.travel
              ? '目的地'
              : ship.returning
                ? '帰還先'
                : '輸送先'}
          <b>{target.name}</b>
        </div>
      )}
      <div className="pair">
        残り Δv<b>{ship.dvLeft.toFixed(2)} km/s</b>
      </div>
      {ship.contract && (
        <>
          <div className="fp-line">
            {products[ship.contract.item].name}
            <b>{creditAmount(ship.contract.quantity)}</b>
          </div>
          <div className="fp-line">
            契約単価<b>{unitCredits(ship.contract.unitPrice, rate)} Cr</b>
          </div>
        </>
      )}
      {ship.parcels?.map(({ contract: c, stop }, i) => (
        <div
          key={i}
          className="fp-line"
          title="同じ船にまとめた荷。単価は1単位あたりのCr。"
        >
          {stop
            ? '2港目・' + (w.bases[stop.targetId]?.name ?? stop.targetId)
            : '混載'}
          　{products[c.item].name}
          <b>
            {creditAmount(c.quantity)}（{unitCredits(c.unitPrice, rate)} Cr）
          </b>
        </div>
      ))}
      {ship.kind === 'cargo' &&
        !ship.travel &&
        resources
          .filter((r) => ship.cargo[r] > 0)
          .map((r) => (
            <div key={r} className="pair">
              {resourceNames[r]}
              <b>{creditAmount(ship.cargo[r])}</b>
            </div>
          ))}
      {(ship.kind === 'colony' || ship.travel) && !ship.unmanned && (
        <div className="pair">
          {ship.stayUntil ? '滞在者' : '乗船者'}
          <b>{amount(ship.passengers)}人</b>
        </div>
      )}
      {ship.fare != null && (
        <div
          className="pair"
          title="片道の燃料・食料・整備と空船の帰路、船の償却、10%の利益を含みます。国、受け入れ先の企業、本人で分担します。"
        >
          運賃（1人）<b>{creditAmount(ship.fare * rate)} Cr</b>
        </div>
      )}
      {ship.fareShares && (
        <div className="pair">
          運賃の分担<b>{splitText(ship.fareShares)}</b>
        </div>
      )}
      {ship.route && ship.kind !== 'colony' && w.day < ship.route.arrive && (
        <div
          className="pair"
          title="航行日数・推進余力・船種・技術・出港地の損傷から算出します。戦闘による損失は含みません。"
        >
          {ship.route.depart >= w.day ? '遭難率の予測' : '出航時の遭難率'}
          <b>
            {(
              (ship.route.depart >= w.day
                ? voyageRisk(w, ship)
                : (ship.risk ?? voyageRisk(w, ship))) * 100
            ).toFixed(1)}
            %
          </b>
        </div>
      )}
      {ship.colonyChance !== undefined && (
        <div
          className="pair"
          title="目的地の環境・航行期間・技術・物資で出発計画時に決まります"
        >
          {ship.unmanned ? '設置成功率' : '入植成功率'}
          <b>{(ship.colonyChance * 100).toFixed(1)}%</b>
        </div>
      )}
      {ship.kind === 'warship' && (
        <div className="pair">
          戦力<b>{ship.strength.toFixed(1)}</b>
        </div>
      )}
      {war?.campaign && (
        <>
          <div className="pair">戦争ID<b>{war.campaign.conflict ?? war.campaign.id}</b></div>
          <div className="pair">戦域<b>{bodyNames[war.campaign.fronts[0].body] ?? war.campaign.fronts[0].body}・{war.campaign.fronts[0].orbit ? '軌道' : '地表'}</b></div>
          <div className="pair">作戦目標<b>{w.bases[war.targetId].name}</b></div>
        </>
      )}
      {war && (
        <div className="pair">
          補給残量<b>{(order?.supply ?? war.supply).toFixed(0)}%</b>
        </div>
      )}
      <div className="rule" />
    </section>
  )
}

export function FleetPanel({
  w,
  renderDay = w.day,
  shipId,
  openShip,
  closeUp,
  clear,
}: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const current = w.ships[shipId]
  const [purpose, setPurpose] = useState(''),
    [port, setPort] = useState('')
  useEffect(() => {
    const scroller = ref.current?.closest('.detailScroll')
    if (scroller) scroller.scrollTop = 0
  }, [current?.id])
  if (current)
    return (
      <div className="fleet-panel" ref={ref}>
        <Selected
          w={w}
          renderDay={renderDay}
          ship={current}
          closeUp={closeUp}
          clear={clear}
        />
      </div>
    )
  const all = Object.values(w.ships)
  const ships = all
    .filter((s) => {
      const kind = s.delivery
        ? 'delivery'
        : s.travel === 'migration'
          ? 'migration'
          : s.travel
            ? 'tour'
            : s.kind
      return (
        (!purpose || purpose === kind) &&
        (!port ||
          s.route?.to === port ||
          s.route?.from === port ||
          (!s.route && s.bodyId === port))
      )
    })
    .sort(
      (a, b) =>
        stage(a, w.day) - stage(b, w.day) ||
        (a.route?.arrive ?? 0) - (b.route?.arrive ?? 0),
    )
  return (
    <div className="fleet-panel" ref={ref}>
      <h3>
        <Satellite />
        太陽系の艦隊
        <span>
          {ships.length} / {all.length} 隻
        </span>
      </h3>
      <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
        <Combo
          aria-label="運航目的"
          value={purpose}
          onChange={(e) => setPurpose(e.target.value)}
          style={{ width: '50%' }}
        >
          {Object.entries({
            '': 'すべての目的',
            migration: '移住',
            tour: '旅行・帰還',
            cargo: '補給・交易',
            delivery: '購入・配備回航',
            warship: '軍事',
            colony: '開拓',
          }).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </Combo>
        <Combo
          aria-label="発着天体"
          value={port}
          onChange={(e) => setPort(e.target.value)}
          style={{ width: '50%' }}
        >
          <option value="">すべての発着地</option>
          {planets
            .filter((id) => id !== 'sun')
            .map((id) => (
              <option key={id} value={id}>
                {names[id]}
              </option>
            ))}
        </Combo>
      </div>
      {!ships.length && (
        <p>
          {all.length
            ? '現在、この条件に合う便はありません。'
            : '現在、稼働中の艦船はありません。拠点が増えると交易や移住、旅行が始まります。'}
        </p>
      )}
      {ships.map((s) => {
        const { icon: Icon, label } = mission(s)
        const f = w.factions[s.ownerId]
        const r = s.route
        const waiting = r && w.day < r.depart
        const building = s.readyDay != null && s.readyDay > w.day
        const status = building
          ? '建造中'
          : !r
            ? idleStatus(s)
            : waiting
              ? '出航待ち'
              : w.day >= r.arrive
                ? '入港待ち'
                : progress(r, renderDay).toFixed(1) + '%'
        return (
          <button key={s.id} className="fp-ship" onClick={() => openShip(s.id)}>
            <span className="fp-line">
              <Icon size={16} color={f.color} />
              <b>{s.name}</b>
              <strong
                style={{ color: f.color }}
                title={r && !waiting ? '飛行時間の経過率' : undefined}
              >
                {status}
              </strong>
            </span>
            <span className="fp-line">
              <span>{flightName(s)}</span>
              {r && (
                <span>
                  {building
                    ? '完成まで' + Math.ceil(s.readyDay! - w.day) + '日'
                    : waiting
                      ? '出航まで' + (r.depart - w.day) + '日'
                      : w.day >= r.arrive
                        ? '到着済み'
                        : '残り' + (r.arrive - w.day) + '日'}
                </span>
              )}
            </span>
            <span className="fp-line">
              <span>
                {label} ・ {f.name}
              </span>
              {r && <span>到着 {date(r.arrive)}</span>}
            </span>
            {r && !waiting && (
              <span className="meter">
                <i
                  style={{
                    width: progress(r, renderDay) + '%',
                    background: f.color,
                  }}
                />
              </span>
            )}
          </button>
        )
      })}
    </div>
  )
}
