import { fuelPort } from '../sim/depot'
import { tree } from '../data/technology'
import { creditAmount as fmt, percentPoints } from './credits'
import { BusinessState } from './Businesses'
import { useMemo, useState, type ReactNode } from 'react'
import {
  ChevronRight,
  ArrowUpRight,
  ChevronLeft,
  Route,
  Factory,
  Ship as ShipIcon,
  Hammer,
  Navigation,
} from 'lucide-react'
import { products } from '../sim/products'
import { yardCapacity, shipParts } from '../sim/shipyard'
import { shipyardLevel, shipyardRequirement } from '../sim/industry'
import { berths, handlingRoom } from '../sim/lines'
import { resources } from '../sim/core'
import { mission } from './FleetPanel'
import { loadRatio, type Freighter } from '../sim/freighter'
import type { World, Base, Ship } from '../sim/types'
import { Combo } from './Combo'
import { date, names, planets, FlagName } from './common'
import './supplyBoard.css'

type Go = (id: string) => void
type Props = { w: World; goBase: Go; goNation: Go; openShip: Go }
const pct = (n: number) => percentPoints(n * 100)
const legs = { outbound: '往路', empty: '空荷で帰港', backhaul: '帰り荷' }
const shipStatus = (s: Ship, day: number) =>
  !s.route
    ? s.waitingFuel != null
      ? '給油待ち'
      : '停泊'
    : s.route.depart > day
      ? '出航待ち'
      : s.route.arrive <= day
        ? '入港待ち'
        : '航行中'
const lineKey = (from: string, to: string, item: number) =>
  from + '|' + to + '|' + item

function summarize(w: World, country: string, body: string) {
  const bases = Object.values(w.bases)
  const ships = Object.values(w.ships)
  const nation = (...ids: (string | undefined)[]) =>
    !country || ids.includes(country)
  const planet = (...ids: (string | undefined)[]) => !body || ids.includes(body)
  const idle = bases.flatMap((b) =>
    (b.parked ?? [])
      .filter((h) => nation(h.ownerId) && planet(b.bodyId))
      .map((h) => ({ b, h })),
  )
  const active = ships.flatMap((s) => {
    const h = s.freighter
    if (!h || s.delivery || !nation(s.ownerId)) return []
    const b = w.bases[h.home]
    return planet(b?.bodyId ?? s.bodyId) ? [{ b, h, s }] : []
  })
  const special = ships
    .filter(
      (s) =>
        s.readyDay != null &&
        s.readyDay > w.day &&
        nation(s.ownerId) &&
        planet(s.bodyId),
    )
    .sort((a, b) => a.readyDay! - b.readyDay!)
  const orders = bases.flatMap((b) =>
    (b.shipOrders ?? [])
      .filter(
        (o) =>
          nation(o.buyer, b.ownerId) &&
          planet(b.bodyId, w.bases[o.targetId]?.bodyId),
      )
      .map((o) => ({ b, o })),
  )
  const moves = ships.flatMap((s) => {
    const d = s.delivery
    if (!d) return []
    const from = w.bases[s.originId ?? ''],
      to = w.bases[s.targetId ?? '']
    return nation(d.buyer, from?.ownerId) &&
      planet(from?.bodyId ?? s.route?.from, to?.bodyId ?? s.route?.to)
      ? [{ from, to, s, d }]
      : []
  })
  const yards = bases
    .filter(
      (b) => b.status !== 'abandoned' && nation(b.ownerId) && planet(b.bodyId),
    )
    .map((b) => ({
      b,
      capacity: yardCapacity(b),
      level: shipyardLevel(b),
      reason: shipyardRequirement(b, w.factions[b.ownerId]),
    }))
    .sort((a, b) => b.capacity - a.capacity || b.level - a.level)
  const matches = new Map<string, Ship[]>()
  for (const s of ships) {
    if (!s.originId || !s.targetId || s.delivery) continue
    const item =
      s.contract?.item ?? (s.quote ? resources.indexOf(s.quote.resource) : -1)
    if (item < 0) continue
    const key = lineKey(s.originId, s.targetId, item)
    const list = matches.get(key) ?? []
    list.push(s)
    matches.set(key, list)
  }
  const lines = Object.values(w.lines ?? {})
    .flatMap((line) => {
      const from = w.bases[line.from],
        to = w.bases[line.to]
      if (
        !nation(from?.ownerId, to?.ownerId) ||
        !planet(from?.bodyId, to?.bodyId)
      )
        return []
      const sails = matches.get(lineKey(line.from, line.to, line.item)) ?? []
      const blocked = !from || !to || !berths(from) || !berths(to)
      const status =
        line.misses >= 6
          ? '終了予定'
          : blocked
            ? '港の利用不可'
            : sails.length
              ? sails.some((s) => s.route && s.route.depart <= w.day)
                ? '運航中'
                : '出航待ち'
              : line.misses > 0
                ? '再試行待ち'
                : line.next <= w.day
                  ? '運航判断待ち'
                  : '次回待ち'
      return [{ from, to, line, status, sails }]
    })
    .sort((a, b) => a.line.next - b.line.next)
  const countries = new Map(
    Object.values(w.factions)
      .filter((f) => nation(f.id))
      .map((f) => [
        f.id,
        { f, idle: 0, active: 0, orders: 0, moves: 0, capacity: 0 },
      ]),
  )
  for (const { h } of idle) {
    const row = countries.get(h.ownerId)
    if (row) row.idle++
  }
  for (const { s } of active) {
    const row = countries.get(s.ownerId)
    if (row) row.active++
  }
  for (const { o } of orders) {
    const row = countries.get(o.buyer)
    if (row) row.orders++
  }
  for (const { d } of moves) {
    const row = countries.get(d.buyer)
    if (row) row.moves++
  }
  for (const { b, capacity } of yards) {
    const row = countries.get(b.ownerId)
    if (row) row.capacity += capacity
  }
  return {
    idle,
    active,
    orders,
    special,
    moves,
    lines,
    yards,
    countries: [...countries.values()].sort(
      (a, b) => b.idle + b.active - a.idle - a.active,
    ),
  }
}

function Sheet<T>({
  title,
  headers,
  rows,
  empty,
  cells,
}: {
  title: string
  headers: string[]
  rows: T[]
  empty: string
  cells: (row: T) => ReactNode
}) {
  const [page, set] = useState(0)
  const size = 10,
    max = Math.max(0, Math.ceil(rows.length / size) - 1),
    current = Math.min(page, max)
  return (
    <section>
      <div className="an-tools">
        <strong>{title}</strong>
        <small>{rows.length}件</small>
        {max > 0 && (
          <div className="sbPager">
            <button
              aria-label={title + 'の前へ'}
              disabled={current === 0}
              className="an-action"
              onClick={() => set(current - 1)}
            >
              <ChevronLeft size={14} />
            </button>
            {current + 1} / {max + 1}
            <button
              aria-label={title + 'の次へ'}
              disabled={current === max}
              className="an-action"
              onClick={() => set(current + 1)}
            >
              <ChevronRight size={14} />
            </button>
          </div>
        )}
      </div>
      {rows.length ? (
        <div className="an-scroll">
          <table aria-label={title}>
            <thead>
              <tr>
                {headers.map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows
                .slice(size * current, size * (current + 1))
                .map((row, i) => (
                  <tr key={i}>{cells(row)}</tr>
                ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>{empty}</p>
      )}
    </section>
  )
}

export function SupplyBoard({ w, goBase, goNation, openShip }: Props) {
  const rate = w.usdPerCr ?? 1
  const [owner, selectNation] = useState('')
  const [location, selectBody] = useState('')
  const [view, setView] = useState('全体')
  const [item, selectItem] = useState('')
  const { lines, idle, active, yards, orders, special, moves, countries } =
    useMemo(() => summarize(w, owner, location), [w, owner, location])
  const all = view === '全体'
  const validBodies = useMemo(
    () => new Set(Object.values(w.bases).map((b) => b.bodyId)),
    [w],
  )
  const port = (b?: Base, showRoom = false) =>
    b ? (
      <>
        <button onClick={() => goBase(b.id)}>
          {b.name}
          <ChevronRight size={13} />
        </button>
        <small>
          {names[b.bodyId]} ・ {w.factions[b.ownerId]?.name}
        </small>
        {showRoom && (
          <small className={handlingRoom(w, b) <= 0 ? 'sbWarn' : ''}>
            荷役の空き {Math.max(0, handlingRoom(w, b))} / {berths(b)}
          </small>
        )}
      </>
    ) : (
      '―'
    )
  const nation = (id: string) =>
    w.factions[id] ? (
      <button onClick={() => goNation(id)}>
        <FlagName f={w.factions[id]} />
      </button>
    ) : (
      '―'
    )
  const ship = (s: Ship) => (
    <button onClick={() => openShip(s.id)}>
      {s.name}
      <ArrowUpRight size={14} />
    </button>
  )
  const provenance = (
    h: Pick<Freighter, 'acquisition' | 'originYard' | 'builder'>,
  ) => {
    const b = w.bases[h.originYard ?? '']
    const label = {
      initial: '初期配備',
      built: '現地建造',
      transfer: '国内回航',
      purchase: '購入・回航',
    }
    return (
      <>
        {h.acquisition ? label[h.acquisition] : '記録なし'}
        {b && (
          <small>
            {names[b.bodyId]} ・ {b.name}（
            {w.factions[h.builder ?? '']?.name ?? '不明'}）
          </small>
        )}
      </>
    )
  }
  const health = (wear?: number) =>
    wear == null ? (
      '―'
    ) : (
      <span className={wear > 0.8 ? 'sbWarn' : ''}>{pct(1 - wear)}</span>
    )
  return (
    <div className="supplyBoard">
      <div className="an-tools">
        <strong>定期航路・造船</strong>
        <Combo
          value={owner}
          aria-label="関係国"
          onChange={(e) => selectNation(e.target.value)}
        >
          <option value="">すべての国</option>
          {Object.values(w.factions).map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </Combo>
        <Combo
          value={location}
          aria-label="関係する天体"
          onChange={(e) => selectBody(e.target.value)}
        >
          <option value="">すべての天体</option>
          {planets
            .filter((id) => validBodies.has(id))
            .map((id) => (
              <option key={id} value={id}>
                {names[id]}
              </option>
            ))}
        </Combo>
        <button
          className="an-action"
          onClick={() => {
            selectNation('')
            selectBody('')
            selectItem('')
            setView('全体')
          }}
        >
          全体に戻す
        </button>
        <time>{date(w.day)}</time>
      </div>
      <div className="sbKeys">
        {(
          [
            [Route, '定期航路', lines.length + ' 路線', '運航判断と次回予定'],
            [
              ShipIcon,
              '保有船',
              idle.length + active.length + ' 隻',
              '待機 ' + idle.length + ' ・ 配船済み ' + active.length,
            ],
            [
              Factory,
              '造船所',
              yards.filter((y) => y.capacity > 0).length + ' 拠点',
              '同時建造枠 ' + yards.reduce((s, y) => s + y.capacity, 0),
            ],
            [
              Hammer,
              '建造',
              orders.length + special.length + ' 隻',
              '建造待ち・建造中',
            ],
            [Navigation, '回航', moves.length + ' 隻', '購入・国内配備'],
          ] as const
        ).map(([Icon, label, value, sub]) => (
          <button
            key={label}
            aria-pressed={view === label}
            title={view === label ? '全項目を表示' : label + 'だけを表示'}
            onClick={() => setView(view === label ? '全体' : label)}
          >
            <span>
              <Icon size={16} />
              {label}
            </span>
            <b>{value}</b>
            <small>{sub}</small>
          </button>
        ))}
      </div>
      <p className="an-note">
        上の項目を選ぶと一覧を絞り込めます。保有船は所有国と母港、定期航路・貨物船の建造・回航は両端の国と天体で検索します。船名を選ぶとゲーム画面で追跡できます。
      </p>
      <div key={owner + '|' + location}>
        {(all || view === '定期航路') && (
          <>
            {!!lines.length && (
              <div className="sbCargo">
                <Combo
                  value={item}
                  aria-label="定期航路の品目"
                  onChange={(e) => selectItem(e.target.value)}
                >
                  <option value="">すべての品目</option>
                  {products.map((p, i) => (
                    <option key={i} value={i}>
                      {p.name}
                    </option>
                  ))}
                </Combo>
              </div>
            )}
            <Sheet
              key={item}
              title="定期航路"
              rows={lines.filter(
                (row) => !item || row.line.item === Number(item),
              )}
              empty={
                item && lines.length
                  ? 'この品目を扱う定期航路はありません。'
                  : '該当する定期航路はありません。継続して運ぶ品目が決まると、運航間隔と次回予定が表示されます。'
              }
              headers={[
                '出発地',
                '納入先',
                '品目',
                '運航状況',
                '前回 / 間隔',
                '次回予定',
                '便数',
                '直近積載量',
                '前回の期待利益',
                '同区間・同品目の便',
              ]}
              cells={({ from, to, line, status, sails }) => (
                <>
                  <td>{port(from, true)}</td>
                  <td>{port(to, true)}</td>
                  <td>{products[line.item]?.name ?? '―'}</td>
                  <td>
                    <span
                      className={
                        line.misses || status === '港の利用不可'
                          ? 'sbWarn'
                          : 'sbGood'
                      }
                    >
                      {status}
                    </span>
                    {line.misses > 0 && <small>見送り {line.misses} 回</small>}
                  </td>
                  <td>
                    {date(line.last)}
                    <small>{fmt(line.interval)}日間隔</small>
                  </td>
                  <td>
                    {line.misses >= 6 ? '―' : date(line.next)}
                    <small>
                      {line.misses >= 6
                        ? '更新なし'
                        : line.next > w.day
                          ? 'あと' + Math.ceil(line.next - w.day) + '日'
                          : '期日到来'}
                    </small>
                  </td>
                  <td>
                    {line.trips}
                    <small>開始 {date(line.start)}</small>
                  </td>
                  <td>{fmt(line.quantity)}</td>
                  <td className={line.profit < 0 ? 'sbWarn' : ''}>
                    {fmt(line.profit * rate)} Cr
                  </td>
                  <td>
                    {sails.length
                      ? sails.map((s) => <div key={s.id}>{ship(s)}</div>)
                      : '―'}
                  </td>
                </>
              )}
            />
            {!!lines.length && (
              <p>
                次回予定は運航を判断する日です。荷役の空きは30日間の受け入れ・積み込み枠の残数です。資材や船の不足、採算、打ち上げ適期により、実際の出航日は変わります。6回連続で運航を見送ると、定期航路は終了します。
              </p>
            )}
          </>
        )}
        {(all || view === '保有船') && (
          <>
            <Sheet
              title="国別の貨物船在庫"
              rows={countries}
              empty="この条件に合う国がありません。"
              headers={[
                '所有国',
                '保有船合計',
                '待機',
                '配船済み',
                '発注残',
                '回航中',
                '同時建造枠',
                '造船技術',
              ]}
              cells={({ f, idle, active, orders, moves, capacity }) => (
                <>
                  <td>{nation(f.id)}</td>
                  <td>
                    <b>{idle + active} 隻</b>
                  </td>
                  <td>{idle}</td>
                  <td>{active}</td>
                  <td>{orders}</td>
                  <td>{moves}</td>
                  <td>{capacity}</td>
                  <td>Lv.{f.tech.shipbuilding}</td>
                </>
              )}
            />
            <p>
              保有船は母港で待機中の船体と配船済みの貨物船の合計です。建造中・回航中の船は母港への配備後に加算します。
            </p>
            <Sheet
              title="母港で待機中"
              rows={idle}
              empty="待機中の船体はありません。"
              headers={[
                '船体番号',
                '所有国',
                '母港',
                '調達方法 / 建造地',
                '船級',
                '建造日',
                '往復数',
                '健全度',
                '最大重量 / 容積',
              ]}
              cells={({ b, h }) => (
                <>
                  <td>{h.hullId}</td>
                  <td>{nation(h.ownerId)}</td>
                  <td>{port(b)}</td>
                  <td>{provenance(h)}</td>
                  <td>
                    {h.className}
                    <small>
                      {h.engine
                        ? tree.propulsion.levels[h.engine - 1]
                        : '機関記録なし'}
                    </small>
                  </td>
                  <td>
                    {h.hullId?.startsWith('H-b') ? '開始前' : date(h.built)}
                  </td>
                  <td>{h.voyage || '未就航'}</td>
                  <td>{health(h.usage?.wear ?? 0)}</td>
                  <td>
                    {fmt(h.maxMass)} / {fmt(h.maxVolume)}
                  </td>
                </>
              )}
            />
            <Sheet
              title="配船済みの貨物船"
              rows={active}
              empty="出航待ち・航行中の貨物船はありません。"
              headers={[
                '船名・船体番号',
                '所有国',
                '母港',
                '調達方法 / 建造地',
                '船級',
                '状態',
                '積載率',
                '行先',
                '到着予定',
                '健全度',
              ]}
              cells={({ b, h, s }) => (
                <>
                  <td>
                    {ship(s)}
                    <small>{h.hullId ?? s.id}</small>
                  </td>
                  <td>{nation(s.ownerId)}</td>
                  <td>{port(b)}</td>
                  <td>{provenance(h)}</td>
                  <td>
                    {h.className}
                    <small>
                      {h.engine
                        ? tree.propulsion.levels[h.engine - 1]
                        : '機関記録なし'}
                    </small>
                  </td>
                  <td>
                    {shipStatus(s, w.day)}
                    <small>{legs[h.leg]}</small>
                  </td>
                  <td>{pct(loadRatio(h, h))}</td>
                  <td>{port(w.bases[s.targetId ?? ''])}</td>
                  <td>{s.route ? date(s.route.arrive) : '―'}</td>
                  <td>{health(h.usage?.wear)}</td>
                </>
              )}
            />
          </>
        )}
        {(all || view === '造船所') && (
          <>
            <Sheet
              title="燃料デポと配船"
              rows={yards}
              empty="この条件に合う港はありません。"
              headers={[
                '港',
                'デポ',
                '供給可能 / 容量',
                '予約量',
                '補充累計',
                '蒸発損失',
                '給油実績',
                '直近の見送り理由',
              ]}
              cells={({ b }) => (
                <>
                  <td>{port(b)}</td>
                  <td>{!b.depot ? '未開設' : fuelPort(b) ? '稼働' : '休止'}</td>
                  <td>
                    {b.depot
                      ? fmt(b.depot.free) + ' / ' + fmt(b.depot.capacity)
                      : '―'}
                  </td>
                  <td>{fmt(b.depot?.reserved ?? 0)}</td>
                  <td>{fmt(b.depot?.intake ?? 0)}</td>
                  <td>{fmt(b.depot?.lost ?? 0)}</td>
                  <td>
                    {fmt(b.depot?.delivered ?? 0)}
                    <small>{b.depot?.calls ?? 0}回</small>
                  </td>
                  <td>
                    {b.dispatchHold && w.day - b.dispatchHold.day <= 90 ? (
                      <>
                        {b.dispatchHold.reason}
                        <small>{date(b.dispatchHold.day)}</small>
                      </>
                    ) : (
                      '―'
                    )}
                  </td>
                </>
              )}
            />
            <p>
              港の備蓄目標の70%を残し、余剰燃料を専用タンクへ移します。自国のデポで予約分を確保し、給油か取消の時点で保管中の蒸発損失を計上します。
            </p>
            <Sheet
              title="造船所の稼働状況"
              rows={yards}
              empty="条件に合う稼働拠点はありません。"
              headers={[
                '拠点',
                '造船所',
                '施設の状態',
                '実効レベル',
                '建造・整備 / 枠',
                '稼働状況・必要条件',
                '維持費充足率',
                '損傷率',
              ]}
              cells={({ b, capacity, level, reason }) => (
                <>
                  <td>{port(b)}</td>
                  <td>{b.facilities[5]?.type ?? '未設置'}</td>
                  <td>
                    {b.businesses?.造船所 ? (
                      <>
                        <BusinessState entry={b.businesses.造船所} />
                        <small>{b.businesses.造船所.reason}</small>
                      </>
                    ) : (
                      '―'
                    )}
                  </td>
                  <td>{fmt(level)}</td>
                  <td>
                    {b.shipOrders?.length ?? 0} / {capacity}
                  </td>
                  <td className={!capacity && reason ? 'sbWarn' : 'sbGood'}>
                    {b.businesses?.造船所?.state === '閉鎖'
                      ? '閉鎖'
                      : !capacity
                        ? (reason ??
                          (b.facilities[5] ? '稼働停止' : '設置可能'))
                        : (b.buildUntil ?? 0) > w.day
                          ? '専用船建造中 ・ ' + date(b.buildUntil!) + 'まで'
                          : (b.shipOrders?.length ?? 0) >= capacity
                            ? '満枠'
                            : '空きあり'}
                  </td>
                  <td>
                    {b.maintenancePaid == null ? '―' : pct(b.maintenancePaid)}
                  </td>
                  <td>{pct(b.damage)}</td>
                </>
              )}
            />
          </>
        )}
        {(all || view === '建造') && (
          <>
            <Sheet
              title="貨物船の建造待ち・建造中"
              rows={orders}
              empty="発注済みの建造案件はありません。"
              headers={[
                '船体番号・船級',
                '発注国',
                '受注港',
                '納入先',
                '状態',
                '進捗 / 所要稼働日',
                '工費',
                '投入部品',
              ]}
              cells={({ b, o }) => (
                <>
                  <td>
                    {o.hull.hullId}
                    <small>
                      {o.hull.className} ・ {o.service ?? '新造'}
                    </small>
                  </td>
                  <td>{nation(o.buyer)}</td>
                  <td>{port(b)}</td>
                  <td>{port(w.bases[o.targetId])}</td>
                  <td>
                    {o.progress >= o.days
                      ? '引き渡し待ち'
                      : !yardCapacity(b)
                        ? '稼働再開待ち'
                        : (b.buildUntil ?? 0) > w.day
                          ? '専用船の完成待ち'
                          : (b.shipOrders?.indexOf(o) ?? 0) >= yardCapacity(b)
                            ? '空き待ち'
                            : o.progress
                              ? '建造中'
                              : '建造待ち'}
                    <small>着手 {date(o.started)}</small>
                  </td>
                  <td>
                    {fmt(o.progress)} / {fmt(o.days)} 日
                    <progress
                      aria-label="建造進捗"
                      max={Math.max(1, o.days)}
                      value={o.progress}
                    />
                  </td>
                  <td>{fmt(o.priceCr * rate)} Cr</td>
                  <td>
                    {shipParts.map((i, j) => (
                      <small key={i}>
                        {products[i].name} {fmt(o.parts[j])}
                      </small>
                    ))}
                  </td>
                </>
              )}
            />
            <p>
              建造日数は造船所が稼働した日数です。別の天体へ引き渡す場合は、建造完了後に回航期間が加わります。
            </p>
            <Sheet
              title="建造中の専用船"
              rows={special}
              empty="現在、建造中の軍艦・移民船・旅客船はありません。"
              headers={[
                '船名',
                '用途',
                '所有国',
                '建造港',
                '目的地',
                '完成予定',
                '残り日数',
                '出航予定',
              ]}
              cells={(s) => (
                <>
                  <td>{ship(s)}</td>
                  <td>{mission(s).label}</td>
                  <td>{nation(s.ownerId)}</td>
                  <td>{port(w.bases[s.originId ?? ''])}</td>
                  <td>{s.route ? names[s.route.to] : '―'}</td>
                  <td>{date(s.readyDay!)}</td>
                  <td>{Math.ceil(s.readyDay! - w.day)}日</td>
                  <td>{s.route ? date(s.route.depart) : '―'}</td>
                </>
              )}
            />
          </>
        )}
        {(all || view === '回航') && (
          <Sheet
            title="購入・配備のための回航"
            rows={moves}
            empty="現在、回航中の船はありません。"
            headers={[
              '船名・船体番号',
              '船級',
              '所有国',
              '出発港',
              '納入先',
              '状態',
              '出発予定',
              '到着予定',
              '取引額',
            ]}
            cells={({ from, to, s, d }) => (
              <>
                <td>
                  {ship(s)}
                  <small>{d.hull.hullId}</small>
                </td>
                <td>{d.hull.className}</td>
                <td>{nation(d.buyer)}</td>
                <td>{port(from)}</td>
                <td>{port(to)}</td>
                <td>{shipStatus(s, w.day)}</td>
                <td>{s.route ? date(s.route.depart) : '未定'}</td>
                <td>{s.route ? date(s.route.arrive) : '未定'}</td>
                <td>
                  {d.priceCr ? fmt(d.priceCr * rate) + ' Cr' : '国内配備'}
                </td>
              </>
            )}
          />
        )}
      </div>
    </div>
  )
}
