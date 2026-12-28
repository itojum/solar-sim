import { orbitResidents } from '../sim/bodyStats'
import { orbitStatus } from './orbitStatus'
import { countryLimit } from './countryLimit'
import { usePages } from './Pages'
import { publicLevel } from '../sim/basicCatalog'
import { asteroids } from '../data/asteroids'
import { Movement, Biography } from './Observation'
import { creditAmount } from './credits'
import { factoryDelay } from '../sim/industrialPolicy'
import { factorySlots, landUsed, enterprises } from '../sim/factories'
import { Combo } from './Combo'
import { Technology, TechPage, FacilityCost } from './Costs'
import { ChartNoAxesCombined, LayoutDashboard } from 'lucide-react'
import {
  canExport,
  canGrow,
  canTour,
  statusNames,
  readiness,
  ageYears,
} from '../sim/stability'
import { expired, foodOutlook, larder, localShelfLife } from '../sim/spoilage'
import { Environment } from './Environment'
import { environments } from '../data/environments'
import { moons, parentOf } from '../data/moons'
import { Satellites, thumbnail } from './Satellites'
import { nationalLedger } from '../sim/national'
import { radius } from '../render/physical'
import { useState } from 'react'
import {
  Globe2,
  Focus,
  UsersRound,
  Flag,
  Building2,
  Boxes,
  ChevronRight,
  Sparkles,
  CloudSun,
  Orbit,
  MapPin,
  Satellite,
  ChevronLeft,
  Network,
} from 'lucide-react'
import type { World, Base, Tech } from '../sim/types'
import {
  resources,
  resourceNames,
  dvLimit,
  relationKey,
  bodies,
} from '../sim/core'
import { axes, axisKeys } from '../data/values'
import { names, planets, amount, goods, colors, FlagName } from './common'
import { elementsAt, position, orbitalPeriod } from '../orbit'
import { FleetPanel } from './FleetPanel'
import type { Mode } from './Scene'
type Props = {
  w: World
  body: string
  base?: Base
  shipId: string
  mode: Mode
  renderDay?: number
  showAccounts?: () => void
  showBaseStats?: (id: string) => void
  showStats?: () => void
  showBodyOverview?: () => void
  showNationalOverview?: (nation: string) => void
  compare?: (parent: string) => void
  focus?: (active: boolean) => void
  focused?: boolean
  tab: number
  setTab: (n: number) => void
  fid: string
  setFid: (id: string) => void
  choose: (id: string, open: boolean) => void
  openBase: (id: string) => void
  openShip: (id: string) => void
  intervene: () => void
  clearShip: () => void
  inspectShip: () => void
}
function Treasury({ w, id }: { w: World; id: string }) {
  const { bases, available, cargo } = nationalLedger(w, id)
  return (
    <>
      <h3>
        <Boxes />
        国家備蓄<span>全{bases.length}拠点</span>
      </h3>
      <Stock
        items={bases.filter(
          (b) => !b.blockade && (b.kind !== 'colony' || canExport(w, b)),
        )}
        ledger={{ available, cargo }}
      />
      <small>
        封鎖中・輸出不可の植民地と船内を除く全国の備蓄。通常の出航費は出発天体の自国備蓄から支出します。
      </small>
    </>
  )
}

export function LocalStock({
  w,
  body,
  id,
  select,
}: {
  w: World
  body: string
  id: string
  select: (id: string) => void
}) {
  const local = Object.values(w.bases).filter(
    (b) => b.bodyId === body && b.status !== 'abandoned',
  )
  const owners = [...new Set(local.map((b) => b.ownerId))]
  if (!owners.length) return null
  const owner = owners.includes(id) ? id : owners[0]
  const items = local.filter((b) => b.ownerId === owner)
  return (
    <>
      <h3>
        <Boxes />
        {names[body]}の備蓄<span>{items.length} 拠点の合計</span>
      </h3>
      <Combo
        aria-label="備蓄を表示する国"
        style={{
          width: '100%',
          marginBottom: 12,
          color: w.factions[owner].color,
        }}
        value={owner}
        onChange={(e) => select(e.target.value)}
      >
        {owners.map((key) => (
          <option key={key} value={key}>
            {w.factions[key].name}
          </option>
        ))}
      </Combo>
      <Stock items={items} />
      <small>
        この天体にある選択国の備蓄。船内の物資を除く
        {items.some((b) => b.blockade) ? '（封鎖中の在庫を含む）' : ''}
      </small>
    </>
  )
}

function ColonyHealth({ w, b }: { w: World; b: Base }) {
  if (b.kind !== 'colony') return null
  return (
    <>
      <h3>
        拠点の安定度<span>{statusNames[b.status ?? 'settling']}</span>
      </h3>
      <div className="pair">
        開拓から {ageYears(w, b).toFixed(1)} 年
        <b>
          {b.stability === undefined
            ? '評価中'
            : Math.round(b.stability) + ' / 100'}
        </b>
      </div>
      <Stats
        data={[
          ['出生', b.unmanned ? '対象外' : canGrow(b) ? '可能' : '停止中'],
          ['輸出', canExport(w, b) ? '可能' : '停止中'],
          [
            '観光受入',
            b.unmanned ? '対象外' : canTour(w, b) ? '可能' : '停止中',
          ],
        ]}
      />
      {!b.unmanned && (
        <div className="pair">
          居住人口 / 定員
          <b>
            {amount(b.population)} / {amount(b.capacity)}
          </b>
        </div>
      )}
      {Object.entries(readiness(b)).map(([key, conditions]) =>
        conditions.length > 0 && (!b.unmanned || key === 'export') ? (
          <p key={key} className="limits">
            <b>
              {key === 'export'
                ? '輸出'
                : key === 'birth'
                  ? '出生'
                  : '観光受入'}
            </b>
            　{conditions.join('、')}
          </p>
        ) : null,
      )}
    </>
  )
}
// Food is eaten oldest first. Leave new harvests out: the question is how long
// what is in store now can still be used.
function FoodLife({ items }: { items: Base[] }) {
  let stock = 0,
    days = 0,
    rot = 0,
    lost = 0,
    kept = 0,
    use = 0
  for (const b of items) {
    if (b.unmanned) continue
    stock += b.stock.food
    const { kept: preserved, use: daily } = larder(b)
    const life = localShelfLife(b)
    const outlook = foodOutlook(b.stock.food, daily, life)
    days = Math.max(days, outlook.days)
    rot += expired(b.stock.food, daily, life)
    lost += outlook.lost
    use += daily
    kept += preserved
  }
  if (!(stock > 0)) return null
  return (
    <small>
      <span data-term="食料の期限" tabIndex={0}>
        食料の期限
      </span>
      ： 約{Math.round(days)}日で使い切るか腐敗（
      {Math.round((100 * lost) / stock)}%が腐敗）。現在は1日に{' '}
      {creditAmount(rot)} が腐敗。腐らない加工食品は {creditAmount(kept)}
      {use > 0 && `（約${Math.round(kept / use)}日分）`}
    </small>
  )
}
function Stock({
  items,
  ledger,
}: {
  items: Base[]
  ledger?: Pick<ReturnType<typeof nationalLedger>, 'available' | 'cargo'>
}) {
  return (
    <div className="stock">
      {resources.map((r) => {
        const Icon = goods[r],
          sum =
            ledger?.available[r] ?? items.reduce((s, b) => s + b.stock[r], 0),
          limit =
            items.reduce(
              (s, b) => s + (ledger && b.blockade ? 0 : b.reserves[r]),
              0,
            ) || 1,
          balance = items.reduce(
            (s, b) =>
              s +
              b.balance[r] +
              (r === 'energy' ? b.energyDelta : r === 'food' ? b.foodDelta : 0),
            0,
          )
        return (
          <div
            className="stockrow"
            key={r}
            title={
              resourceNames[r] +
              '　備蓄率 ' +
              Math.round((sum / limit) * 100) +
              '% ／ 日次収支 ' +
              (balance > 0 ? '+' : '') +
              creditAmount(balance) +
              (ledger ? ' ／ 船内 ' + creditAmount(ledger.cargo[r]) : '')
            }
          >
            <span>
              <Icon color={colors[r]} />
              {resourceNames[r]}
            </span>
            <div className="meter">
              <i
                style={{
                  width: Math.min(100, (sum / limit) * 100) + '%',
                  backgroundColor: colors[r],
                }}
              />
            </div>
            <strong>{creditAmount(sum)}</strong>
          </div>
        )
      })}
      <FoodLife items={items} />
    </div>
  )
}
function Stats({ data }: { data: [string, string | number][] }) {
  return (
    <div className="stats">
      {data.map(([k, v]) => (
        <div key={k}>
          <small>{k}</small>
          <strong>{v}</strong>
        </div>
      ))}
    </div>
  )
}
function BasePage({
  w,
  b,
  back,
  stats,
}: {
  stats?: () => void
  w: World
  b: Base
  back: () => void
}) {
  const depot = w.orbitalDepots?.[b.id]
  return (
    <section className="basePage">
      <button className="return" onClick={back}>
        <ChevronLeft /> 拠点一覧に戻る
      </button>
      <h3>
        <MapPin />
        {b.name}
      </h3>
      {stats && (
        <button className="openStats" onClick={stats}>
          <LayoutDashboard /> 拠点の詳細を開く <ChevronRight />
        </button>
      )}
      <div className="baseOwner">
        <FlagName f={w.factions[b.ownerId]} />
        <span>{b.unmanned ? '無人採掘' : amount(b.population) + '人'}</span>
      </div>
      {!!b.visitors && (
        <div className="pair">
          旅行客<b>{amount(b.visitors)}人</b>
        </div>
      )}

      <div className="pair">
        拠点GDP
        <b>
          {b.accounts
            ? creditAmount(b.accounts.gdp * (w.usdPerCr ?? 1)) + ' Cr / 年'
            : '—'}
        </b>
      </div>
      {!b.unmanned && b.welfare !== undefined && (
        <div className="pair">
          生活物資の充足率<b>{Math.round(b.welfare * 100)}%</b>
        </div>
      )}
      {b.status !== 'abandoned' && (
        <>
          <div className="pair">
            基礎施設
            <b>
              {b.facilities.filter((v, i) => i !== 5 && v.level > 0).length} 件
            </b>
          </div>
          {b.habitat && (
            <div className="pair">
              住居
              <b>
                {b.habitat.type} Lv.{publicLevel(b, b.habitat.level)}
              </b>
            </div>
          )}
          <div className="pair">
            工場・鉱山
            <b>{b.factories?.length ?? '―'} 件</b>
          </div>
          <div className="pair">
            <span data-term="工場の敷地" tabIndex={0}>
              工場の敷地
            </span>
            <b>
              {landUsed(b).toFixed(1)} /{' '}
              {factorySlots(b, w.factions[b.ownerId])}
            </b>
          </div>
          {b.kind !== 'station' && (
            <div className="pair">
              専用ドック
              <b>{Number(enterprises(b).includes('造船所'))} / 1 枠</b>
            </div>
          )}
          {b.factoryProjects?.map((project) => (
            <div className="pair" key={project.name}>
              {factoryDelay(b, w.factions[b.ownerId], project)
                ? '工事中断'
                : '建設中'}
              <b>
                {project.name}　{+project.progress.toFixed(2)} /{' '}
                {project.months} 期
              </b>
            </div>
          ))}
          {b.recovery && (
            <div className="pair">
              復旧政策<b>造船部材を優先</b>
            </div>
          )}
        </>
      )}
      {depot?.colony && (
        <div className="pair">
          軌道コロニー
          <b>
            {orbitStatus(w.day, depot, b)} ・ {depot.habitat?.people ?? 0}人
          </b>
        </div>
      )}
      <ColonyHealth w={w} b={b} />
      <FacilityCost b={b} f={w.factions[b.ownerId]} />
      <h3>
        <CloudSun />
        {b.weather.name}　{b.weather.temp}°C
      </h3>
      <Stats
        data={[
          [
            b.bodyId === 'mars' ? '砂塵' : '雲量',
            Math.round(b.weather.cloud * 100) + '%',
          ],
          ['不満', b.unrest.toFixed(1)],
          ['独自性', b.identity.toFixed(1)],
        ]}
      />
      <Movement w={w} b={b} />
      <div className="pair">
        生産 / 日<b>{creditAmount(b.production)}</b>
      </div>
      <div className="pair">
        発電への影響
        <b>
          {b.energyDelta > 0 ? '+' : ''}
          {creditAmount(b.energyDelta)} / 日
        </b>
      </div>
      <div className="pair">
        食料への影響
        <b>
          {b.foodDelta > 0 ? '+' : ''}
          {creditAmount(b.foodDelta)} / 日
        </b>
      </div>
      <div className="pair">
        損傷率<b>{(b.damage * 100).toFixed(1)}%</b>
      </div>
      {b.blockade && <em>封鎖中</em>}
      <Stock items={[b]} />
    </section>
  )
}
export function Detail({
  w,
  body,
  base,
  shipId,
  mode,
  focus,
  focused = false,
  renderDay = w.day,
  showAccounts,
  showStats,
  showBodyOverview,
  showNationalOverview,
  showBaseStats,
  compare,
  tab,
  setTab,
  fid,
  setFid,
  choose,
  openBase,
  openShip,
  intervene,
  clearShip,
  inspectShip,
}: Props) {
  const [system, allNations] = useState(false)
  const [person, select] = useState('')
  const [nation, setNation] = useState('')
  const [topic, setTopic] = useState<{ fid: string; field: Tech }>()
  const limit = countryLimit(w)
  const living =
    tab === 2 ? Object.values(w.factions).filter((x) => !x.mergedInto) : []
  const directory = usePages(
    living.sort((a, b) => (b.accounts?.gdp ?? 0) - (a.accounts?.gdp ?? 0)),
    '国家一覧',
    body,
    limit,
  )
  const relations = usePages(
    tab === 2
      ? Object.values(w.factions).filter((x) => !x.mergedInto && x.id !== fid)
      : [],
    '外交関係',
    fid,
    limit,
  )
  const reading = topic?.fid === fid && tab === 2 ? topic.field : undefined
  const selector = (
    <Combo
      className="bodyTitle"
      title="天体を選択"
      aria-label="天体を選択"
      value={body}
      onChange={(e) => choose(e.target.value, false)}
      icon={(p) =>
        p ? (
          <i
            className={parentOf(p) ? 'comboBody satellite' : 'comboBody'}
            style={{ backgroundImage: thumbnail(p) }}
          />
        ) : (
          <Globe2 />
        )
      }
    >
      {!body && (
        <option disabled value="">
          天体を選択
        </option>
      )}
      {planets.map((p) => (
        <option key={p} value={p} data-search={names[parentOf(p) ?? '']}>
          {names[p]}
        </option>
      ))}
    </Combo>
  )
  if (!body) {
    const ships = Object.values(w.ships)
    return (
      <aside aria-label="選択なし">
        <div className="banner emptySelection">{selector}</div>
        <div className="selectionPrompt">
          <h3>
            <Orbit size={19} />
            太陽系
          </h3>
          <p>軌道図で天体や船を選ぶと、ここに詳細が表示されます。</p>
          <Combo
            aria-label="船を選択"
            value=""
            disabled={!ships.length}
            onChange={(e) => openShip(e.target.value)}
          >
            <option value="" disabled>
              {ships.length
                ? '船を選択（' + ships.length + '隻）'
                : '航行中の船なし'}
            </option>
            {ships.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} ・ {w.factions[s.ownerId]?.name}
              </option>
            ))}
          </Combo>
        </div>
        <div className="asideFoot">
          <button className="outline interveneButton" onClick={intervene}>
            <Sparkles size={19} />
            介入する
          </button>
        </div>
      </aside>
    )
  }
  const currentBase =
    tab === 1 && mode === 'base' && base?.bodyId === body ? base : undefined
  const backToBases = () => {
    choose(body, true)
    setTab(1)
  }
  const bases = Object.values(w.bases).filter((b) => b.bodyId === body)
  const active = bases.filter((b) => b.status !== 'abandoned')
  const pop = active.reduce((n, b) => n + b.population, orbitResidents(w, body))
  const localOwners = new Set(active.map((b) => b.ownerId))
  const counts = new Map<string, number>()
  if (system)
    for (const f of Object.values(w.factions))
      if (!f.mergedInto) counts.set(f.id, 0)
  let total = 0
  for (const b of system ? Object.values(w.bases) : active) {
    if (b.status === 'abandoned' || w.factions[b.ownerId].mergedInto) continue
    counts.set(b.ownerId, (counts.get(b.ownerId) ?? 0) + b.population)
    total += b.population
  }
  for (const id in w.orbitalDepots) {
    const d = w.orbitalDepots[id]
    if (
      (system || d.bodyId === body) &&
      d.habitat?.people &&
      !w.factions[d.ownerId]?.mergedInto
    ) {
      counts.set(d.ownerId, (counts.get(d.ownerId) ?? 0) + d.habitat.people)
      total += d.habitat.people
    }
  }
  const fs = Array.from(counts, ([id, n]) => ({ f: w.factions[id], n })).sort(
    (a, b) => b.n - a.n,
  )
  const top = fs.slice(0, limit)
  const rest = fs.slice(limit)
  const f = w.factions[fid]?.mergedInto ? undefined : w.factions[fid]
  const uninhabited = !active.length
  const giant = environments[body]?.medium === 'gas'
  const findFaction = (id: string) => {
    select('')
    setTopic(undefined)
    setTab(2)
    setFid(id)
  }
  return (
    <aside>
      <div
        className={'banner ' + body + (focus ? ' hasFocusControl' : '')}
        style={{
          backgroundImage:
            moons[body] || asteroids[body]
              ? 'linear-gradient(90deg,#0c1829 3%,#0c1929af 46%,transparent 90%),' +
                thumbnail(body)
              : 'linear-gradient(90deg,#0c1829 1%,#0c1929b5 32%,transparent 82%),url(/small/' +
                body +
                '.jpg)',
        }}
      >
        {selector}
        <div className="english">{body.toUpperCase()}</div>
        {focus && (
          <button
            className="bodyFocus"
            aria-pressed={focused}
            aria-keyshortcuts="F"
            title={
              focused
                ? 'フォーカスを解除（Esc）'
                : names[body] + 'を実縮尺で追尾（F）'
            }
            onClick={() => {
              focus(!focused)
            }}
          >
            <Focus size={16} />
            {focused ? 'フォーカス解除' : '天体にフォーカス'}
            <kbd aria-hidden="true">{focused ? 'Esc' : 'F'}</kbd>
          </button>
        )}
        <button
          className="goPlanet"
          onClick={() => choose(body, true)}
          title="惑星視点へ"
        >
          <Globe2 />
        </button>
      </div>
      <div className="summary">
        {[
          [UsersRound, '人口', amount(pop)],
          [Building2, '拠点', active.length],
          [Flag, '国家', localOwners.size],
        ].map(([Icon, k, v]: any, i) => (
          <button
            key={k}
            onClick={() => (i === 0 && showStats ? showStats() : setTab(i))}
          >
            <small>
              <Icon />
              {k}
            </small>
            <strong>{v}</strong>
          </button>
        ))}
      </div>
      <div className="tabs">
        {['詳細', '拠点', '国家', '艦隊', '軌道'].map((s, i) => (
          <button
            key={s}
            className={tab === i ? 'active' : ''}
            onClick={() => {
              setTopic(undefined)
              if (i === 1 && currentBase) backToBases()
              else setTab(i)
              setFid('')
            }}
          >
            {s}
          </button>
        ))}
      </div>
      <div
        className={tab === 0 ? 'detailScroll overview' : 'detailScroll'}
        key={[tab, fid, body, currentBase?.id, reading].join(':')}
      >
        {tab === 0 && showBodyOverview && (
          <button className="openStats" onClick={showBodyOverview}>
            <LayoutDashboard /> 天体の詳細を開く <ChevronRight />
          </button>
        )}
        {tab === 0 && showAccounts && (
          <button className="openStats" onClick={showAccounts}>
            <ChartNoAxesCombined />
            天体GDP{' '}
            {w.bodyAccounts?.[body]
              ? creditAmount(w.bodyAccounts[body].gdp * (w.usdPerCr ?? 1)) +
                ' Cr / 年'
              : w.accountsDay
                ? '—'
                : '初回決算前'}
            <ChevronRight />
          </button>
        )}
        {tab === 0 && showStats && (
          <button className="openStats" onClick={showStats}>
            <ChartNoAxesCombined />
            天体統計・人口推移
            <ChevronRight />
          </button>
        )}
        {tab === 0 && (
          <Satellites w={w} body={body} choose={choose} compare={compare} />
        )}
        {tab === 0 && uninhabited && body !== 'sun' && (
          <Environment w={w} body={body} />
        )}
        {tab === 0 &&
          !giant &&
          (!uninhabited ? (
            <>
              <LocalStock
                w={w}
                body={body}
                id={
                  localOwners.has(nation)
                    ? nation
                    : system
                      ? active[0].ownerId
                      : fs[0].f.id
                }
                select={setNation}
              />
              <div className="rule" />
              <h3>
                <Flag />
                国家分布<span>{total ? '人口比' : '無人施設'}</span>
              </h3>
              <div className="scopeSwitch">
                <button
                  aria-pressed={!system}
                  onClick={() => allNations(false)}
                >
                  この天体
                </button>
                <button aria-pressed={system} onClick={() => allNations(true)}>
                  太陽系全体
                </button>
              </div>
              <small>
                {fs.length}か国 ・ 新興国{' '}
                {fs.filter(({ f }) => f.parentId).length}か国
              </small>
              <div className="shares">
                {top.map(({ f, n }) => (
                  <i
                    key={f.id}
                    style={{
                      width: (total ? n / total : 1 / fs.length) * 100 + '%',
                      background: f.color,
                    }}
                  />
                ))}
                {!!rest.length && (
                  <i
                    style={{
                      width:
                        (total
                          ? rest.reduce((sum, x) => sum + x.n, 0) / total
                          : rest.length / fs.length) *
                          100 +
                        '%',
                      background: '#5b6f83',
                    }}
                  />
                )}
              </div>
              {top.map(({ f, n }) => (
                <button
                  key={f.id}
                  className="factionRow"
                  onClick={() => findFaction(f.id)}
                >
                  <FlagName f={f} />
                  <time>
                    {total && n
                      ? n / total < 0.001
                        ? '0.1%未満'
                        : ((n / total) * 100).toFixed(1) + '%'
                      : '無人'}
                  </time>
                  <ChevronRight />
                </button>
              ))}
              {!!rest.length && <small>その他 {rest.length}か国</small>}
            </>
          ) : (
            <>
              <h3>
                <Orbit />
                天体情報
              </h3>
              <p>
                {body === 'pluto'
                  ? '冥王星は準惑星です。約17°傾いた楕円軌道を巡り、近日点では海王星より太陽に近づきます。'
                  : body === 'sun'
                    ? '太陽系の中心に位置する恒星です。'
                    : bases.length
                      ? '放棄された拠点があります。'
                      : '未開拓です。各国は環境と技術、航路から開拓計画を立てます。'}
              </p>
              {body !== 'sun' && (
                <Stats
                  data={[
                    [
                      '太陽からの距離',
                      Math.hypot(...position(body, w.day)).toFixed(2) + ' AU',
                    ],
                    ['開拓枠', bodies[body]?.slots ?? 0],
                  ]}
                />
              )}
              {body === 'sun' && <Diameter body={body} />}
              {body !== 'sun' && (
                <>
                  <h3>資源の産出倍率</h3>
                  {resources.map((r, i) => (
                    <div className="pair" key={r}>
                      {resourceNames[r]}
                      <b>× {bodies[body].yield[i].toFixed(2)}</b>
                    </div>
                  ))}
                </>
              )}
              <button className="outline" onClick={() => choose(body, true)}>
                <Globe2 />
                天体を観察
              </button>
            </>
          ))}
        {tab === 0 && !uninhabited && <Environment w={w} body={body} />}
        {currentBase && (
          <BasePage
            b={currentBase}
            w={w}
            back={backToBases}
            stats={
              showBaseStats ? () => showBaseStats(currentBase.id) : undefined
            }
          />
        )}
        {tab === 1 && !currentBase && (
          <>
            <h3>
              <MapPin />
              拠点一覧<span>{bases.length} 拠点</span>
            </h3>
            {!bases.length && <p>この天体に拠点はありません。</p>}
            {bases.map((b) => (
              <button
                key={b.id}
                onClick={() => openBase(b.id)}
                className="entry"
              >
                {b.kind === 'station' ? (
                  <Satellite />
                ) : (
                  <Building2 color={w.factions[b.ownerId].color} />
                )}
                <div>
                  <b>{b.name}</b>
                  <small>
                    {w.factions[b.ownerId].name} ・{' '}
                    {b.unmanned ? '無人採掘' : amount(b.population) + '人'}
                  </small>
                  {w.orbitalDepots?.[b.id]?.colony && (
                    <small>
                      軌道コロニー ・{' '}
                      {orbitStatus(w.day, w.orbitalDepots[b.id], b)}
                    </small>
                  )}
                  <small className="weatherRow">
                    {b.status && statusNames[b.status] + ' ・ '}
                    {b.weather.name}　{b.weather.temp}°C
                    {b.visitors ? '　旅行客 ' + amount(b.visitors) + '人' : ''}
                    {b.damage > 0.01 && (
                      <em>　損傷 {Math.round(b.damage * 100)}%</em>
                    )}
                  </small>
                </div>
                <ChevronRight />
              </button>
            ))}
          </>
        )}
        {tab === 2 && f && reading && (
          <TechPage f={f} field={reading} back={() => setTopic(undefined)} />
        )}
        {tab === 2 &&
          !reading &&
          (!f ? (
            <>
              <h3>
                <Flag />
                国家一覧<span>名目GDPの大きい順</span>
              </h3>
              {directory.pager}
              {directory.rows
                .map((x) => ({
                  x,
                  bases: Object.values(w.bases).filter(
                    (b) => b.ownerId === x.id && b.status !== 'abandoned',
                  ),
                  gdp: x.accounts?.gdp,
                  war: w.wars.some(
                    (a) => a.attacker === x.id || a.defender === x.id,
                  ),
                }))
                .map(({ x, bases, gdp, war }) => (
                  <button
                    key={x.id}
                    onClick={() => findFaction(x.id)}
                    className="factionRow factionCard"
                  >
                    <FlagName f={x} />
                    <time>
                      {war && <em>交戦中 ・ </em>}
                      {x.overlordId ? '属国 ・ ' : ''}
                      首都 {names[w.bases[x.capitalId].bodyId]}
                    </time>
                    <ChevronRight />
                    <small>
                      <span>
                        人口{' '}
                        <b>
                          {amount(
                            bases.reduce(
                              (n, b) => n + b.population,
                              orbitResidents(w, undefined, x.id),
                            ),
                          )}
                          人
                        </b>
                      </span>
                      <span>
                        GDP{' '}
                        <b>
                          {gdp == null
                            ? '集計前'
                            : creditAmount(gdp * (w.usdPerCr ?? 1)) + ' Cr/年'}
                        </b>
                      </span>
                      <span>
                        拠点 <b>{bases.length}</b>
                      </span>
                    </small>
                  </button>
                ))}
            </>
          ) : (
            <>
              <button className="return" onClick={() => setFid('')}>
                <ChevronLeft />
                国家一覧
              </button>
              <h3>
                <FlagName f={f} />
              </h3>
              {f.overlordId && w.factions[f.overlordId] && (
                <button
                  className="factionRow"
                  onClick={() => findFaction(f.overlordId!)}
                >
                  宗主国 <FlagName f={w.factions[f.overlordId]} />
                  <ChevronRight />
                </button>
              )}
              {showNationalOverview && (
                <button
                  className="openStats"
                  onClick={() => showNationalOverview(f.id)}
                >
                  <LayoutDashboard />
                  国の詳細を開く
                  <ChevronRight />
                </button>
              )}
              <h3>
                国の気質<span>中間からの傾き（最大100）</span>
              </h3>
              <div className="traitList">
                {axisKeys.map((key) => {
                  const v = f.values[key]
                  const lean = Math.round(Math.abs(v - 50) * 2)
                  return (
                    <div key={key}>
                      <span className={v < 50 && lean ? 'on' : ''}>
                        {axes[key].low}
                      </span>
                      <i aria-hidden="true">
                        <i
                          style={{
                            background: f.color,
                            left: Math.min(50, v) + '%',
                            width: Math.abs(v - 50) + '%',
                          }}
                        />
                      </i>
                      <span className={v > 50 && lean ? 'on' : ''}>
                        {axes[key].high}
                      </span>
                      <b>
                        {lean
                          ? (v < 50 ? axes[key].low : axes[key].high) +
                            '寄り ' +
                            lean
                          : '中間'}
                      </b>
                    </div>
                  )
                })}
              </div>
              <div className="pair">
                国家GDP（最新30日）
                <b>
                  {f.accounts
                    ? creditAmount(f.accounts.gdp * (w.usdPerCr ?? 1)) +
                      ' Cr / 年'
                    : '—'}
                </b>
              </div>
              {f.budget && (
                <div className="pair">
                  財政収支（最新30日）
                  <b>
                    {creditAmount(f.budget.balance * (w.usdPerCr ?? 1))} Cr / 年
                  </b>
                </div>
              )}
              <Treasury w={w} id={f.id} />
              <div className="pair">
                累計交易損益
                <b>
                  {creditAmount((f.tradeProfit ?? 0) * (w.usdPerCr ?? 1))} Cr
                </b>
              </div>
              <Technology f={f} inspect={(field) => setTopic({ fid, field })} />
              <div className="pair">
                利用可能 Δv<b>{dvLimit(f)} km/s</b>
              </div>
              <h3>有名人物</h3>
              {person && w.people[person]?.factionId === f.id ? (
                <Biography p={w.people[person]} w={w} back={() => select('')} />
              ) : (
                <>
                  {!Object.values(w.people).some(
                    (p) => p.factionId === f.id,
                  ) && <p>現在、該当者はいません。</p>}
                  {Object.values(w.people)
                    .filter((p) => p.factionId === f.id)
                    .map((p) => (
                      <button
                        key={p.id}
                        className="pair watchLink"
                        onClick={() => select(p.id)}
                      >
                        {p.role}
                        <b>
                          {p.name}　{Math.floor((w.day - p.born) / 365.2425)}歳
                        </b>
                      </button>
                    ))}
                </>
              )}
              <h3>
                <Network />
                外交関係<span>友好度（−100〜+100）</span>
              </h3>
              {relations.pager}
              {relations.rows.map((x) => (
                <button
                  className="factionRow"
                  key={x.id}
                  onClick={() => findFaction(x.id)}
                >
                  <FlagName f={x} />
                  <time>
                    {w.wars.some(
                      (a) =>
                        [a.attacker, a.defender].includes(x.id) &&
                        [a.attacker, a.defender].includes(f.id),
                    )
                      ? '交戦中'
                      : (() => {
                          const v = Math.round(
                            w.relations[relationKey(f.id, x.id)] ?? 0,
                          )
                          return (
                            (v >= 40 ? '友好 ' : v <= -40 ? '険悪 ' : '中立 ') +
                            (v > 0 ? '+' : v < 0 ? '−' : '') +
                            Math.abs(v)
                          )
                        })()}
                  </time>
                </button>
              ))}
            </>
          ))}
        {tab === 3 && (
          <FleetPanel
            renderDay={renderDay}
            w={w}
            shipId={shipId}
            openShip={openShip}
            clear={clearShip}
            closeUp={inspectShip}
          />
        )}
        {tab === 4 && <Elements body={body} day={w.day} />}
      </div>
      <div className="asideFoot">
        <button className="outline interveneButton" onClick={intervene}>
          <Sparkles size={19} />
          介入する
        </button>
      </div>
    </aside>
  )
}

function Elements({ body, day }: { body: string; day: number }) {
  if (body === 'sun') return <Diameter body={body} />
  const moon = parentOf(body),
    el = elementsAt(body, day)
  const au = (n: number) =>
    moon
      ? Math.round(n * 149597870.7).toLocaleString() + ' km'
      : n.toFixed(4) + ' AU'
  const earth = position(moon ?? 'sun', day)
  const d = Math.hypot(...position(body, day).map((x, i) => x - earth[i]))
  const period = orbitalPeriod(body) / 365.256
  const norm = (n: number) => (((n % 360) + 360) % 360).toFixed(3) + '°'
  return (
    <>
      <h3>
        <Orbit />
        {names[body]}の公転軌道
      </h3>
      <div className="pair">
        平均直径<b>{Math.round(2 * radius[body]).toLocaleString()} km</b>
      </div>
      <Stats
        data={[[moon ? names[moon] + 'からの距離' : '太陽からの距離', au(d)]]}
      />
      {[
        [moon ? '近点距離' : '近日点', au(el.a * (1 - el.e))],
        [moon ? '遠点距離' : '遠日点', au(el.a * (1 + el.e))],
        ['軌道長半径', au(el.a)],
        ['軌道傾斜角', Math.abs(el.i).toFixed(4) + '°'],
        ['離心率', el.e.toFixed(5)],
        ['昇交点黄経', norm(el.node + (el.i < 0 ? 180 : 0))],
        ['近点引数', norm(el.peri - el.node - (el.i < 0 ? 180 : 0))],
        [
          '公転周期',
          moon
            ? (moons[body]?.period.toFixed(3) ?? '27.32') + ' 日'
            : period < 2
              ? (period * 365.256).toFixed(1) + ' 日'
              : period.toFixed(2) + ' 年',
        ],
      ].map(([k, v]) => (
        <div className="pair" key={k}>
          {k}
          <b>{v}</b>
        </div>
      ))}
      <Diameter body={body} />
      <p>
        {body === 'pluto'
          ? '冥王星の傾きと太陽からの距離の変化は「側面」と「上面」で比較できます。'
          : ''}
        基準面は J2000
        黄道面です。上面は黄道北極から見た図で、右が春分点方向です。
        {moon
          ? names[body] + 'は' + names[moon] + 'を中心とした近似楕円です。'
          : '距離は公転軌道を基にした近似値です。'}
      </p>
    </>
  )
}

function Diameter({ body }: { body: string }) {
  const other = body === 'sun' ? 'jupiter' : body
  return (
    <>
      <h3>
        直径の比較<span>同一縮尺</span>
      </h3>
      <div className="sizeCompare">
        {['sun', other].map((id) => (
          <div key={id}>
            <i
              style={{
                width: (radius[id] / radius.sun) * 100 + '%',
                backgroundImage: thumbnail(id),
              }}
            />
            <small>{names[id]}</small>
          </div>
        ))}
      </div>
      <div className="pair">
        太陽の直径<b>1,391,400 km</b>
      </div>
      <div className="pair">
        {names[other]}との直径比
        <b>{(radius.sun / radius[other]).toFixed(1)} 倍</b>
      </div>
    </>
  )
}
