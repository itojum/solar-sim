import { traitTerm } from './glossary'
import { axes, axisKeys, type Axis } from '../data/values'
import { Demography } from './Demography'
import { creditAmount } from './credits'
import { Biography, Priorities } from './Observation'
import { enterprises } from '../sim/factories'
import { Living } from './Living'
import { useState, type ReactNode } from 'react'
import {
  ArrowUpRight,
  CircleDot,
  Factory,
  Shield,
  UsersRound,
  Globe2,
  Microscope,
  Radar,
  Scale,
  Landmark,
  Handshake,
  Rocket,
} from 'lucide-react'
import { Sovereignty } from './Sovereignty'
import type { Request, Save } from '../worker/types'
import type { Base, Faction, World, EventKind } from '../sim/types'
import { YEAR, techs, relationKey, dvLimit } from '../sim/core'
import { stats, power } from '../sim/economy'
import { regime, stance } from '../sim/tariff'
import { statusNames } from '../sim/stability'
import { Research } from './Research'
import { tree, knowledgeLink } from '../sim/technology'
import { amount, date, names, FlagName, events } from './common'
import './country.css'

type LinkTo = (id: string) => void
type CountryProps = {
  send?: (r: Request) => void
  save: Save
  id: string
  page: string
  goNation: LinkTo
  goBody: LinkTo
  goPage?: LinkTo
}
type Profile = {
  w: World
  f: Faction
  bases: Base[]
  goNation: LinkTo
  goBody: LinkTo
  goPage?: LinkTo
}
const percent = (v: number) => Math.round(v * 100) + '%'
const money = (w: World, value?: number) => {
  return value == null ? '—' : creditAmount(value * (w.usdPerCr ?? 1)) + ' Cr'
}
const active = (b: Base) => b.status !== 'abandoned'
const score = (x: number) =>
  x > 0 ? '+' + Math.round(x) : String(Math.round(x))
function Nation({ f, go }: { f: Faction; go: LinkTo }) {
  return (
    <button className="ctLink" onClick={() => go(f.id)}>
      <FlagName f={f} />
      <ArrowUpRight />
    </button>
  )
}
function Place({
  body,
  go,
  children,
}: {
  body: string
  go: LinkTo
  children?: ReactNode
}) {
  return (
    <button className="ctLink" onClick={() => go(body)}>
      {children ?? names[body]}
      <ArrowUpRight />
    </button>
  )
}
// Opposed traits face each other across the middle. The bar grows toward
// the side the nation leans to; its length is the distance from neutral.
function ValueAxis({
  axis,
  value,
  color,
}: {
  axis: Axis
  value: number
  color: string
}) {
  const { low, high } = axes[axis]
  const v = Math.min(100, Math.max(0, value)),
    lean = Math.round(Math.abs(v - 50) * 2)
  const side = v < 50 ? low : high
  return (
    <div className="ctAxis">
      <span
        data-trait
        data-term={traitTerm(low)}
        tabIndex={0}
        className={v < 50 ? 'on' : ''}
      >
        {low}
      </span>
      <span
        className="ctAxisTrack"
        role="img"
        aria-label={lean ? side + '寄り ' + lean : low + 'と' + high + 'の中間'}
      >
        <i
          style={{
            background: color,
            left: Math.min(50, v) + '%',
            width: Math.abs(v - 50) + '%',
          }}
        />
      </span>
      <span
        data-trait
        data-term={traitTerm(high)}
        tabIndex={0}
        className={v > 50 ? 'on' : ''}
      >
        {high}
      </span>
      <b>{lean || '中間'}</b>
    </div>
  )
}
function Meter({
  value,
  color = 'var(--an-active)',
}: {
  value: number
  color?: string
}) {
  return (
    <span className="an-track">
      <span
        style={{
          background: color,
          width: Math.min(100, Math.max(0, value)) + '%',
        }}
      />
    </span>
  )
}
function Metrics({ rows }: { rows: [typeof Globe2, string, ReactNode][] }) {
  return (
    <div className="ctMetrics">
      {rows.map(([Icon, label, value]) => (
        <div key={label}>
          <span>
            <Icon />
            {label}
          </span>
          <b>{value}</b>
        </div>
      ))}
    </div>
  )
}
function Recent({
  w,
  f,
  goBody,
  types,
  title,
}: {
  w: World
  f: Faction
  goBody: LinkTo
  types: EventKind[]
  title: string
}) {
  const rows = []
  for (let i = w.chronicle.length - 1; i >= 0 && rows.length < 6; i--) {
    const e = w.chronicle[i]
    if (!types.includes(e.kind) || !e.actors.includes(f.id)) continue
    const [label, Icon, color] = events[e.kind]
    rows.push(
      <div className="ctEvent" key={i}>
        <time>{date(e.day)}</time>
        <span style={{ color }}>
          <Icon />
          {label}
        </span>
        <span>{e.text}</span>
        {e.bodyId && <Place body={e.bodyId} go={goBody} />}
      </div>,
    )
  }
  return rows.length ? (
    <section className="ctBox">
      <h3>{title}</h3>
      {rows}
    </section>
  ) : null
}

function Overview({ w, f, bases, goNation, goBody, goPage }: Profile) {
  const [person, select] = useState('')
  if (person && w.people[person]?.factionId === f.id)
    return <Biography p={w.people[person]} w={w} back={() => select('')} />
  const capital = w.bases[f.capitalId]
  const [population, , tech, military] = stats(w, f.id)
  const leaders = w.activePeople
    .map((id) => w.people[id])
    .filter((p) => p?.factionId === f.id && p.died === undefined)
  const living = bases.filter(active)
  const children = Object.values(w.factions).filter((c) => c.parentId === f.id)
  const currentWars = w.wars.filter(
    (v) => v.attacker === f.id || v.defender === f.id,
  )
  return (
    <>
      <Metrics
        rows={[
          [UsersRound, '居住人口', amount(population) + '人'],
          [Landmark, '名目GDP / 年', money(w, f.accounts?.gdp)],
          [Microscope, '技術水準', tech + ' / ' + techs.length * 5],
          [Shield, '総合軍事力', military],
        ]}
      />
      <Priorities f={f} />
      <Living bases={bases} rate={w.usdPerCr ?? 1} />
      <Demography w={w} bases={living} />
      <div className="ctSplit">
        <section className="ctBox">
          <h3>
            <FlagName f={f} />
            {goPage && (
              <button className="ctLink" onClick={() => goPage('外交')}>
                外交を開く <ArrowUpRight />
              </button>
            )}
          </h3>
          <dl>
            <div>
              <dt>成立</dt>
              <dd>{date(f.founded)}</dd>
            </div>
            <div>
              <dt>首都</dt>
              <dd>
                {capital ? (
                  <Place body={capital.bodyId} go={goBody}>
                    {capital.name} ・ {names[capital.bodyId]}
                  </Place>
                ) : (
                  '—'
                )}
              </dd>
            </div>
            <div>
              <dt>領土</dt>
              <dd>
                {new Set(living.map((b) => b.bodyId)).size}天体 ・{' '}
                {living.length}拠点
              </dd>
            </div>
            <div>
              <dt>現存施設</dt>
              <dd>
                <button
                  className="ctLink"
                  disabled={!goPage}
                  onClick={() => goPage?.('施設')}
                >
                  {living.reduce((n, b) => n + enterprises(b).length, 0)} 件{' '}
                  <ArrowUpRight />
                </button>
              </dd>
            </div>
            <div>
              <dt>財政収支 / 年</dt>
              <dd>
                <button
                  className="ctLink"
                  disabled={!goPage}
                  onClick={() => goPage?.('財政')}
                >
                  {f.budget ? money(w, f.budget.balance) : '初回決算前'}{' '}
                  <ArrowUpRight />
                </button>
              </dd>
            </div>
            <div>
              <dt>通商方針</dt>
              <dd>{f.policy ?? stance(f)}</dd>
            </div>
            <div>
              <dt>政体</dt>
              <dd>{f.government?.name ?? '—'}</dd>
            </div>
            <div>
              <dt>財政路線</dt>
              <dd>{f.course?.name ?? '初回決算前'}</dd>
            </div>
            <div>
              <dt>軍事状況</dt>
              <dd>{currentWars.length ? '交戦中' : '平時'}</dd>
            </div>
            {f.parentId && w.factions[f.parentId] && (
              <div>
                <dt>独立元</dt>
                <dd>
                  <Nation f={w.factions[f.parentId]} go={goNation} />
                </dd>
              </div>
            )}
            {children.length > 0 && (
              <div>
                <dt>独立した国</dt>
                <dd>
                  {children.map((c) => (
                    <Nation key={c.id} f={c} go={goNation} />
                  ))}
                </dd>
              </div>
            )}
          </dl>
        </section>
        <section className="ctBox">
          <h3>国家の価値観</h3>
          <p className="ctNote">
            中央から離れた側の性質が強く、その国が選べる政策を決めます。
          </p>
          {axisKeys.map((k) => (
            <ValueAxis key={k} axis={k} value={f.values[k]} color={f.color} />
          ))}
          <h3 className="ctPeople">
            主要人物
            {goPage && (
              <button className="ctLink" onClick={() => goPage('主要人物')}>
                人物一覧 <ArrowUpRight />
              </button>
            )}
          </h3>
          {leaders.length ? (
            leaders.slice(0, 3).map((p) => (
              <button
                className="ctPerson"
                key={p.id}
                onClick={() => select(p.id)}
              >
                <span>{p.role}</span>
                {p.name}
                <small>{Math.floor((w.day - p.born) / YEAR)}歳</small>
              </button>
            ))
          ) : (
            <span className="ctMuted">現在、該当者はいません。</span>
          )}
        </section>
      </div>
    </>
  )
}

function People({ w, f }: Pick<Profile, 'w' | 'f'>) {
  const [archive, setArchive] = useState(false)
  const [page, move] = useState(0)
  const [person, select] = useState('')
  if (person && w.people[person]?.factionId === f.id)
    return <Biography p={w.people[person]} w={w} back={() => select('')} />
  const all = archive
    ? Object.values(w.people)
    : w.activePeople.map((id) => w.people[id])
  const people = all
    .filter((p) => p?.factionId === f.id && (p.died != null) === archive)
    .sort((a, b) => (b.died ?? b.born) - (a.died ?? a.born))
  const count = Math.max(1, Math.ceil(people.length / 40))
  const current = Math.min(page, count - 1)
  return (
    <>
      <div className="an-tools">
        <strong>主要人物</strong>
        <FlagName f={f} />
        <div className="an-switch">
          {['現役', '物故者・引退者'].map((name, i) => (
            <button
              key={name}
              aria-pressed={Boolean(i) === archive}
              onClick={() => {
                setArchive(Boolean(i))
                move(0)
              }}
            >
              {name}
            </button>
          ))}
        </div>
        <span>{people.length.toLocaleString('ja-JP')}人</span>
      </div>
      {people.length ? (
        <div className="an-scroll">
          <table>
            <thead>
              <tr>
                {[
                  '名前',
                  '役割',
                  '生年月日',
                  archive ? '没日・引退日' : '年齢',
                  ...(archive ? ['当時の年齢'] : []),
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {people.slice(current * 40, current * 40 + 40).map((p) => (
                <tr key={p.id}>
                  <td>
                    <button className="watchLink" onClick={() => select(p.id)}>
                      {p.name}
                    </button>
                  </td>
                  <td>{p.role}</td>
                  <td>{date(p.born)}</td>
                  {archive && <td>{date(p.died!)}</td>}
                  <td>{Math.floor(((p.died ?? w.day) - p.born) / YEAR)}歳</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="an-note">該当する人物の記録がありません。</p>
      )}
      {count > 1 && (
        <div className="an-tools">
          <button
            className="an-action"
            disabled={current === 0}
            onClick={() => move(current - 1)}
          >
            前へ
          </button>
          {current + 1} / {count}
          <button
            className="an-action"
            disabled={current + 1 === count}
            onClick={() => move(current + 1)}
          >
            次へ
          </button>
        </div>
      )}
    </>
  )
}

function Territory({ f, bases, goBody }: Profile) {
  const living = bases.filter(active)
  const worlds = new Set(living.map((b) => b.bodyId))
  const population = living.reduce((n, b) => n + b.population, 0)
  const room = living.reduce((n, b) => n + b.capacity, 0)
  const sorted = [...bases].sort(
    (a, b) =>
      Number(b.id === f.capitalId) - Number(a.id === f.capitalId) ||
      Number(active(b)) - Number(active(a)) ||
      b.population - a.population,
  )
  return (
    <>
      <Metrics
        rows={[
          [Globe2, '進出天体', worlds.size],
          [CircleDot, '稼働拠点', living.length],
          [Factory, 'うち無人拠点', living.filter((b) => b.unmanned).length],
          [
            UsersRound,
            '居住区の使用率',
            room ? percent(population / room) : '—',
          ],
        ]}
      />
      <div className="an-scroll">
        <table>
          <thead>
            <tr>
              {[
                '天体',
                '拠点',
                '種別',
                '現況',
                '人口',
                '収容力',
                '安定度',
                '不満',
                '独自性',
              ].map((t) => (
                <th key={t}>{t}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((b) => (
              <tr key={b.id} onClick={() => goBody(b.bodyId)}>
                <td>
                  <button>
                    {names[b.bodyId]} <ArrowUpRight />
                  </button>
                </td>
                <td>
                  {b.name}
                  {f.capitalId === b.id && (
                    <small className="ctCapital">首都</small>
                  )}
                </td>
                <td>
                  {b.unmanned
                    ? '無人採掘場'
                    : b.kind === 'city'
                      ? '都市圏'
                      : b.kind === 'station'
                        ? 'ステーション'
                        : '植民地'}
                </td>
                <td
                  className={
                    b.blockade ||
                    b.status === 'declining' ||
                    b.status === 'evacuating'
                      ? 'ctDanger'
                      : ''
                  }
                >
                  {b.blockade
                    ? '封鎖中'
                    : b.status
                      ? statusNames[b.status]
                      : '稼働中'}
                </td>
                <td>{amount(b.population)}人</td>
                <td>{b.capacity ? amount(b.capacity) + '人' : '—'}</td>
                <td>{b.stability == null ? '—' : Math.round(b.stability)}</td>
                <td>{b.unmanned ? '—' : Math.round(b.unrest)}</td>
                <td>{b.unmanned ? '—' : Math.round(b.identity)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!bases.length && <p className="an-note">領有する拠点はありません。</p>}
      <p className="an-note">
        放棄した拠点は稼働拠点と収容力の集計から除きます。天体名を選ぶと、その天体の詳細を確認できます。
      </p>
    </>
  )
}

function Military({ w, f, bases, goNation, goBody }: Profile) {
  const ships = Object.values(w.ships).filter(
    (s) => s.ownerId === f.id && s.kind === 'warship',
  )
  const wars = w.wars.filter((v) => v.attacker === f.id || v.defender === f.id)
  return (
    <>
      <Metrics
        rows={[
          [Shield, '総合軍事力', power(w, f)],
          [Rocket, '派遣中の艦隊', ships.length],
          [Radar, '交戦中', wars.length + '件'],
          [Landmark, '国防費 / 年', money(w, f.budget?.defense)],
        ]}
      />
      {wars.map((v) => {
        const offensive = v.attacker === f.id
        const other = w.factions[offensive ? v.defender : v.attacker],
          base = w.bases[v.targetId],
          ship = w.ships[v.shipId]
        return (
          <section key={v.shipId} className="ctBox">
            <h3>
              {offensive ? '攻撃' : '防衛'} ・ {v.cause}
              <time>{date(v.started)} 開戦</time>
            </h3>
            <div className="ctCombat">
              <span>
                交戦相手　
                <Nation f={other} go={goNation} />
              </span>
              {base && (
                <span>
                  作戦目標　
                  <Place go={goBody} body={base.bodyId}>
                    {base.name}（{names[base.bodyId]}）
                  </Place>
                </span>
              )}
              <span>
                {base?.blockade
                  ? '封鎖中'
                  : ship?.route && ship.route.depart > w.day
                    ? '出航待機'
                    : '接近中'}
              </span>
            </div>
            <div className="ctScale long">
              攻撃側の補給
              <Meter value={v.supply} />
              <b>{Math.round(v.supply)}%</b>
            </div>
            <div className="ctScale long">
              占領の進捗
              <Meter value={v.siege} color="#ffad68" />
              <b>{Math.round(v.siege)}%</b>
            </div>
          </section>
        )
      })}
      <section className="ctBox">
        <h3>遠征艦隊</h3>
        {ships.length ? (
          <div className="an-scroll">
            <table>
              <thead>
                <tr>
                  {[
                    '艦隊名',
                    '目的地',
                    '任務',
                    '戦力',
                    '到着予定',
                    '残りΔv',
                  ].map((v) => (
                    <th key={v}>{v}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ships.map((s) => {
                  const id =
                    s.route?.to ?? w.bases[s.targetId ?? '']?.bodyId ?? s.bodyId
                  return (
                    <tr key={s.id}>
                      <td>{s.name}</td>
                      <td>
                        <Place go={goBody} body={id} />
                      </td>
                      <td>
                        {s.returning
                          ? '帰投'
                          : s.route
                            ? s.route.depart > w.day
                              ? '出航待機'
                              : '遠征中'
                            : '封鎖中'}
                      </td>
                      <td>{s.strength.toFixed(1)}</td>
                      <td>{s.route ? date(s.route.arrive) : '—'}</td>
                      <td>{s.dvLeft.toFixed(1)} km/s</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="ctMuted">現在、派遣中の艦隊はありません。</div>
        )}
      </section>
      <div className="ctSplit">
        <section className="ctBox">
          <h3>軍備</h3>
          <dl>
            <div>
              <dt>兵器技術</dt>
              <dd>
                {tree.weapons.levels[f.tech.weapons - 1]} ・ Lv.{f.tech.weapons}
              </dd>
            </div>
            <div>
              <dt>最大Δv</dt>
              <dd>{dvLimit(f)} km/s</dd>
            </div>
            <div>
              <dt>現役の提督</dt>
              <dd>{f.bonuses['提督'] ?? 0}人</dd>
            </div>
          </dl>
        </section>
        <section className="ctBox">
          <h3>国内の軍需備蓄</h3>
          {[37, 38].map((i) => {
            const held = bases
              .filter(active)
              .reduce((sum, b) => sum + (b.plant?.stock[i] ?? 0), 0)
            const target = bases
              .filter(active)
              .reduce((sum, b) => sum + (b.plant?.target[i] ?? 0), 0)
            return (
              <div key={i} className="ctScale">
                {i === 37 ? '兵器' : '弾薬'}
                <Meter value={target ? (100 * held) / target : 0} />
                <b>{target ? percent(held / target) : '—'}</b>
              </div>
            )
          })}
          <small className="ctMuted">各拠点の備蓄目標に対する保有率</small>
        </section>
      </div>
      <Recent
        title="交戦記録"
        w={w}
        f={f}
        goBody={goBody}
        types={['war', 'blockade', 'capture', 'peace']}
      />
    </>
  )
}

function Diplomacy({ w, f, goNation, goBody, goPage }: Profile) {
  const others = Object.values(w.factions)
    .filter((o) => o.id !== f.id && !o.mergedInto)
    .map((o) => ({
      other: o,
      relation: w.relations[relationKey(f.id, o.id)] ?? 0,
      state: regime(w, o.id, f.id),
      war: w.wars.some(
        (v) => relationKey(v.attacker, v.defender) === relationKey(f.id, o.id),
      ),
    }))
    .sort((a, b) => b.relation - a.relation)
  return (
    <>
      <Metrics
        rows={[
          [
            Handshake,
            '自由貿易協定',
            others.filter((r) => r.state === '自由貿易協定').length + 'か国',
          ],
          [
            Scale,
            '関税同盟',
            others.filter((r) => r.state === '関税同盟').length + 'か国',
          ],
          [
            Shield,
            '全面禁輸',
            others.filter((r) => r.state === '全面禁輸').length + 'か国',
          ],
          [Radar, '交戦相手', others.filter((r) => r.war).length + 'か国'],
        ]}
      />
      <div className="ctTreatySummary">
        <span>
          優遇貿易協定 {others.filter((r) => r.state === '優遇貿易協定').length}
          か国
        </span>
        <span>
          宗主国・属国 {others.filter((r) => r.state === '宗主国・属国').length}
          か国
        </span>
        {goPage && (
          <button
            type="button"
            className="ctLink"
            onClick={() => goPage('貿易・関税')}
          >
            協定の評価と品目別関税 <ArrowUpRight />
          </button>
        )}
      </div>
      <div className="an-scroll">
        <table>
          <thead>
            <tr>
              {[
                '相手国',
                '外交関係',
                '通商関係',
                '技術交流',
                '相手国の通商方針',
                '軍事力',
              ].map((v) => (
                <th key={v}>{v}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {others.map(({ other, relation, state, war }) => (
              <tr key={other.id}>
                <td>
                  <Nation f={other} go={goNation} />
                  {other.overlordId === f.id ? (
                    <small className="ctCapital">属国</small>
                  ) : f.overlordId === other.id ? (
                    <small className="ctCapital">宗主国</small>
                  ) : other.parentId === f.id ? (
                    <small className="ctCapital">独立国</small>
                  ) : f.parentId === other.id ? (
                    <small className="ctCapital">独立元</small>
                  ) : null}
                </td>
                <td>
                  <div className="ctRelation">
                    <span>
                      <i
                        style={{
                          width: Math.abs(relation) / 2 + '%',
                          left: 50 + Math.min(relation, 0) / 2 + '%',
                          background: relation < 0 ? '#ff8d78' : '#6ae1b6',
                        }}
                      />
                    </span>
                    <b>{score(relation)}</b>
                  </div>
                </td>
                <td className={war || state === '全面禁輸' ? 'ctDanger' : ''}>
                  {war ? '交戦中 ・ ' : ''}
                  {state}
                </td>
                <td>
                  {knowledgeLink(w, f, other, '軍事') ??
                    knowledgeLink(w, f, other, '生産') ??
                    '—'}
                </td>
                <td>{other.policy ?? stance(other)}</td>
                <td>{power(w, other)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="an-note">
        外交関係は−100から＋100の範囲です。中央の目盛りは中立を表します。通商協定があり関係が＋50以上で共同研究、自由貿易以上で＋72以上なら防衛研究も対象になります。
      </p>
      <Recent
        title="最近の外交"
        w={w}
        f={f}
        goBody={goBody}
        types={['war', 'diplomacy', 'independence', 'peace']}
      />
    </>
  )
}

function Technology({ w, f, bases, goBody }: Profile) {
  return (
    <>
      <Research key={f.id} w={w} f={f} bases={bases} />
      <Recent
        w={w}
        f={f}
        goBody={goBody}
        title="最近の研究成果"
        types={['tech']}
      />
    </>
  )
}

export function Country({
  send,
  save,
  id,
  page,
  goNation,
  goBody,
  goPage,
}: CountryProps) {
  const w = save.world,
    f = w.factions[id]
  if (!f) return <p className="an-note">指定された国家の記録はありません。</p>
  if (page === '主要人物')
    return (
      <div className="ctReport">
        <People w={w} f={f} />
      </div>
    )
  if (f.mergedInto && page !== '外交') {
    const successor = w.factions[f.mergedInto]
    return (
      <div className="ctReport">
        <section className="ctBox">
          <h3>
            <FlagName f={f} />
            {f.extinct ? '消滅' : '合併済み'}
            {f.mergedAt != null && <time>{date(f.mergedAt)}</time>}
          </h3>
          <p>
            {f.extinct ? '' : 'この国は'}
            {successor ? <Nation f={successor} go={goNation} /> : '他国'}
            {f.extinct
              ? 'が領有権・資産・債務を継承しました。住民がいなくなり、国家は消滅しました。'
              : 'に合併されました。'}
          </p>
          {goPage && (
            <button className="ctLink" onClick={() => goPage('歴史')}>
              {f.extinct ? '消滅前' : '合併前'}の歴史を開く <ArrowUpRight />
            </button>
          )}
        </section>
      </div>
    )
  }
  const bases = Object.values(w.bases).filter((b) => b.ownerId === id)
  const View =
    page === '軍事'
      ? Military
      : page === '外交'
        ? Diplomacy
        : page === '技術'
          ? Technology
          : page === '領土'
            ? Territory
            : Overview
  return (
    <div className="ctReport">
      {page === '外交' && (
        <Sovereignty key={f.id} w={w} f={f} goNation={goNation} send={send} />
      )}
      {!f.mergedInto && (
        <View
          w={w}
          f={f}
          bases={bases}
          goBody={goBody}
          goNation={goNation}
          goPage={goPage}
        />
      )}
    </div>
  )
}
