import { LocalLevels } from './Services'
import { Demography } from './Demography'
import { Frontier } from './Frontier'
import { AdvancedPower } from './AdvancedPower'
import { Institutions } from './Institutions'
import { useMarkers } from './graphMarkers'
import { Movement } from './Observation'
import { creditAmount } from './credits'
import { Living } from './Living'
import { useEffect, useMemo, useRef, useState } from 'react'
import uPlot from 'uplot'
import 'uplot/dist/uPlot.min.css'
import {
  ArrowUpRight,
  CloudSun,
  Factory,
  Orbit,
  UsersRound,
} from 'lucide-react'
import type { Base } from '../sim/types'
import type { Save } from '../worker/types'
import { industrialDemand, industrySummary } from '../sim/industry'
import { habitatLimit, usableCapacity } from '../sim/habitat'
import { supportLimits } from '../sim/support'
import { foodOutlook } from '../sim/spoilage'
import { START_DAY, resources, resourceNames } from '../sim/core'
import { statusNames, canExport, canGrow, canTour } from '../sim/stability'
import { amount, colors, date, FlagName, goods, names } from './common'
import './settlement.css'

type Subject = { save: Save; base: Base }
type Go = (id: string) => void
const exact = (n: number) => Math.round(n).toLocaleString('ja-JP')
const quantity = (n: number) =>
  Math.abs(n) < 100
    ? n.toLocaleString('ja-JP', { maximumFractionDigits: 2 })
    : amount(n)
const pct = (n: number) => Number((n * 100).toFixed(1)) + '%'
const kind = (b: Base) =>
  b.kind === 'city'
    ? '都市圏'
    : b.kind === 'station'
      ? '軌道ステーション'
      : b.ring
        ? '軌道居住区'
        : b.unmanned
          ? '無人採掘場'
          : '植民地'

function Values({ rows }: { rows: [string, string | number][] }) {
  return (
    <dl>
      {rows.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}
const essential = ['food', 'water', 'energy'] as const
const flowFormat = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 3 })
const flow = (n: number) =>
  n > 0 && n < 0.001 ? '0.001未満' : flowFormat.format(n)
const daysLeft = (stock: number, daily: number) => {
  if (!(daily > 0)) return '―'
  const days = stock / daily
  if (days > 0 && days < 0.1) return '0.1日未満'
  return (Math.round(days * 10) / 10).toLocaleString('ja-JP') + ' 日'
}

function LifeSupport({ save, base: b }: Subject) {
  const w = save.world,
    f = w.factions[b.ownerId]
  if (b.status === 'abandoned')
    return (
      <p className="an-note">
        放棄された拠点のため、生活維持の実績はありません。
      </p>
    )
  const housing = b.unmanned ? null : habitatLimit(b, f)
  const limits = supportLimits(b, f)
  const end = w.accountsDay
  const days =
    end && end > START_DAY
      ? Math.max(0, Math.min(30, end - (b.settledAt ?? b.founded)))
      : 0
  const measured = days > 0 && b.plant != null
  return (
    <section className="lifeSupport">
      <div className="an-tools">
        <strong>生活維持と自給率</strong>
        {measured && end != null ? (
          <span>
            {date(end)} までの {days} 日間の実績
          </span>
        ) : (
          <span>{days > 0 ? '生産・消費の記録なし' : '初回集計前'}</span>
        )}
      </div>
      {housing != null && (
        <div className="housing">
          <span>
            住宅の定員 <b>{exact(b.capacity)} 人</b>
          </span>
          <span>
            実効定員 <b>{exact(usableCapacity(b, f))} 人</b>
          </span>
          <span>
            持続可能な住宅容量の目安{' '}
            <b>
              {Number.isFinite(housing) ? exact(housing) + ' 人' : '上限なし'}
            </b>
          </span>
          {Number.isFinite(housing) && housing > 0 && (
            <span>
              目安に対する居住人口{' '}
              <b
                style={{
                  color: b.population > housing ? '#ff9a83' : '#73e2c4',
                }}
              >
                {pct(b.population / housing)}
              </b>
            </span>
          )}
        </div>
      )}
      <div className="an-scroll">
        <table>
          <thead>
            <tr>
              <th>資源</th>
              <th>現地生産上限 / 日</th>
              <th>実生産 / 日</th>
              <th>実消費 / 日</th>
              <th>必要量 / 日</th>
              <th>自給率（必要量比）</th>
              <th>現在の備蓄</th>
              <th>備蓄のみ</th>
              <th>現地生産を継続</th>
            </tr>
          </thead>
          <tbody>
            {essential.map((r) => {
              const index = resources.indexOf(r)
              const made = b.plant?.made?.[index],
                spoiled = b.plant?.spoiled?.[index] ?? 0,
                drawn = b.plant?.used?.[index],
                used = drawn == null ? drawn : Math.max(0, drawn - spoiled)
              const production = measured && made != null ? made / days : null
              const consumption = measured && used != null ? used / days : null
              // Autonomous mine utilities are already recorded entirely as
              // industrial inputs. Never charge their baseline load twice.
              const demand = industrialDemand(b, r)
              const inputs = measured
                ? (b.plant?.inputs?.[index] ?? 0) / days
                : 0
              const needs =
                consumption == null
                  ? null
                  : Math.max(
                      consumption,
                      b.unmanned ? Math.max(demand, inputs) : demand + inputs,
                    )
              const ratio =
                production != null && needs != null && needs > 0
                  ? production / needs
                  : null
              const deficit = ratio != null && ratio < 1 - 1e-9
              const stock = b.stock[r]
              const Icon = goods[r]
              const decay = r === 'food' ? (b.foodDecay ?? 0) : 0
              // Stored food runs out sooner than plain division suggests.
              const lasting = (daily: number) =>
                daily > 0
                  ? daysLeft(foodOutlook(stock, daily, decay).days, 1)
                  : '―'
              return (
                <tr key={r}>
                  <td>
                    <span>
                      <Icon color={colors[r]} size={15} />
                      {resourceNames[r]}
                    </span>
                  </td>
                  <td>
                    {Number.isFinite(limits[r]) ? flow(limits[r]) : '上限なし'}
                  </td>
                  <td
                    title={
                      measured && made != null
                        ? days + '日合計 ' + flow(made)
                        : undefined
                    }
                  >
                    {production == null ? '―' : flow(production)}
                  </td>
                  <td
                    title={
                      measured && used != null
                        ? days + '日合計 ' + flow(used)
                        : undefined
                    }
                  >
                    {consumption == null ? '―' : flow(consumption)}
                  </td>
                  <td>{needs == null ? '―' : flow(needs)}</td>
                  <td
                    style={{
                      color:
                        ratio == null
                          ? 'var(--an-muted)'
                          : deficit
                            ? '#ffad80'
                            : '#73e2c4',
                    }}
                  >
                    {ratio == null
                      ? '―'
                      : deficit && ratio >= 0.9995
                        ? '100%未満'
                        : pct(ratio)}
                    {deficit && stock <= 1e-9 && (
                      <small className="supportWarning">備蓄枯渇</small>
                    )}
                  </td>
                  <td>{flow(stock)}</td>
                  <td>{needs == null ? '―' : lasting(needs)}</td>
                  <td>
                    {ratio == null || production == null || needs == null
                      ? '―'
                      : !deficit
                        ? '減少なし'
                        : lasting(needs - production)}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="an-note">
        {housing != null &&
          '実効定員は建設済みの住宅定員と持続可能な住宅容量の小さい方です。'}{' '}
        現地生産上限は現在の条件での目安です。実生産と実消費は直近の集計期間の日平均です。腐敗した食料は実消費に含みません。自給率は現地生産量を必要量で割った値です。物資不足で実消費が減っても、必要量には現在の基礎需要と直近の工業投入量の合計を最低限見込みます。無人採掘は基礎需要を含む投入量と基礎需要の大きい方を使います。備蓄の残り日数は輸送が止まった場合に、必要量を何日分まかなえるかの試算です。食料は、今の腐敗の速さも見込みます。
      </p>
    </section>
  )
}

export function Settlement({
  save,
  base: b,
  openBase,
  goBody,
  goNation,
  goFacilities,
}: Subject & {
  openBase: Go
  goBody: Go
  goNation: Go
  goFacilities?: () => void
}) {
  const w = save.world,
    f = w.factions[b.ownerId],
    p = industrySummary(b, f),
    sky = b.weather
  const active = b.status !== 'abandoned'
  const type = kind(b)
  const state = b.status ? statusNames[b.status] : '稼働中'
  const credits = b.accounts ? b.accounts.gdp * (w.usdPerCr ?? 1) : undefined
  return (
    <div className="settlement">
      <div className="an-tools">
        <strong>{b.name}</strong>
        <span>
          {type} ・ {state}
        </span>
        {b.blockade && <em>封鎖中</em>}
        {active && b.recovery && (
          <span className="factoryRecover">物流復旧中 ・ 造船部材優先</span>
        )}
        <button className="an-action" onClick={() => goBody(b.bodyId)}>
          <Orbit size={16} />
          {names[b.bodyId]}
        </button>
        <button className="an-action" onClick={() => goNation(f.id)}>
          <FlagName f={f} />
        </button>
        {goFacilities && (
          <button className="an-action" onClick={goFacilities}>
            <Factory size={16} />
            施設一覧
          </button>
        )}
        <button className="an-action" onClick={() => openBase(b.id)}>
          <ArrowUpRight size={16} />
          ゲーム画面で開く
        </button>
      </div>
      <div className="an-stocks">
        <div>
          <span>居住人口</span>
          <b>{exact(b.population)} 人</b>
        </div>
        <div>
          <span>名目GDP（年換算）</span>
          <b
            title={
              credits == null
                ? ''
                : credits.toLocaleString('ja-JP', {
                    maximumSignificantDigits: 9,
                  }) + ' Cr'
            }
          >
            {credits == null ? '―' : creditAmount(credits) + ' Cr'}
          </b>
        </div>
        <div>
          <span>生産量 / 日</span>
          <b>{quantity(b.production)}</b>
        </div>
        <div>
          <span>損傷率</span>
          <b style={{ color: b.damage > 0.01 ? '#ff9881' : undefined }}>
            {pct(b.damage)}
          </b>
        </div>
        <div>
          <span>設備稼働率</span>
          <b>{pct(p.utilization)}</b>
        </div>
      </div>
      <Movement w={w} b={b} />
      <Living bases={[b]} rate={w.usdPerCr ?? 1} />
      <Demography w={w} bases={[b]} />
      <LocalLevels w={w} b={b} />
      <LifeSupport save={save} base={b} />
      <AdvancedPower w={w} b={b} />
      <Frontier w={w} b={b} />
      <Institutions w={w} b={b} />
      <div className="settlementGrid">
        <section>
          <h3>
            <UsersRound />
            居住環境
          </h3>
          <Values
            rows={[
              ['設立日', date(b.founded)],

              ['訪問者', exact(b.visitors ?? 0) + ' 人'],
              ['不満', quantity(b.unrest) + ' / 100'],
              ['独自性', quantity(b.identity) + ' / 100'],
              [
                '生活物資の充足率',
                b.unmanned || b.welfare == null ? '―' : pct(b.welfare),
              ],
            ]}
          />
          {b.kind === 'colony' && (
            <Values
              rows={[
                [
                  '安定度',
                  b.stability == null
                    ? '評価中'
                    : quantity(b.stability) + ' / 100',
                ],
                [
                  '出生',
                  b.unmanned ? '対象外' : canGrow(b) ? '可能' : '停止中',
                ],
                ['輸出', canExport(w, b) ? '可能' : '停止中'],
                [
                  '観光受入',
                  b.unmanned ? '対象外' : canTour(w, b) ? '可能' : '停止中',
                ],
              ]}
            />
          )}
        </section>
        <section>
          <h3>
            <CloudSun />
            天候と位置
          </h3>
          {sky ? (
            <Values
              rows={[
                ['天候', sky.name],
                ['気温', sky.temp.toFixed(1) + ' ℃'],
                [b.bodyId === 'mars' ? '砂塵' : '雲量', pct(sky.cloud)],
                ['降水強度', pct(sky.precipitation)],
                [
                  '緯度・経度',
                  sky.lat.toFixed(1) + '° / ' + sky.lon.toFixed(1) + '°',
                ],
                ['発電への影響 / 日', quantity(b.energyDelta)],
                ['食料への影響 / 日', quantity(b.foodDelta)],
              ]}
            />
          ) : (
            <p className="an-note">気象記録がありません。</p>
          )}
        </section>
      </div>
    </div>
  )
}

export function BasePopulation({ save, base }: Subject) {
  const el = useRef<HTMLDivElement>(null)
  const [cursor, hover] = useState<number>()
  const points = useMemo(() => {
    const samples: { day: number; population: number }[] = []
    for (const s of save.series) {
      const population = s.basePopulation?.[base.id]
      if (
        population == null ||
        s.day < base.founded ||
        s.day >= save.world.day ||
        s.day <= (samples.at(-1)?.day ?? -Infinity)
      )
        continue
      samples.push({ day: s.day, population })
    }
    samples.push({
      day: save.world.day,
      population: Math.round(base.population),
    })
    return samples
  }, [save, base])
  const shown = points[cursor ?? -1] ?? points.at(-1)!
  const historyPlugins = useMarkers()
  useEffect(() => {
    const node = el.current
    if (!node) return
    hover(undefined)
    const size = () => ({ width: node.clientWidth, height: node.clientHeight })
    const axis = {
      stroke: '#a6b9cf',
      font: '12px sans-serif',
      ticks: { show: false },
      grid: { stroke: '#21354a', width: 1 },
    }
    const plot = new uPlot(
      {
        plugins: historyPlugins,
        ...size(),
        legend: { show: false },
        scales: {
          x: { time: false },
          y: {
            range: (_, lo, hi) =>
              hi === 0 ? [0, 1] : uPlot.rangeNum(lo, hi, 0.08, true),
          },
        },
        axes: [
          {
            ...axis,
            space: 105,
            values: (_, days) =>
              days.map((d, i) =>
                i && date(days[i - 1]) === date(d) ? '' : date(d),
              ),
          },
          {
            ...axis,
            size: 115,
            space: 42,
            values: (_, ys) =>
              ys.map((y) => (Number.isInteger(y) ? exact(y) : '')),
          },
        ],
        series: [
          {},
          {
            label: '居住人口',
            width: 2,
            stroke: '#5bd9ff',
            fill: '#5bd9ff10',
            points: { show: points.length < 4, size: 6 },
          },
        ],
        cursor: { drag: { x: false, y: false }, points: { size: 7 } },
        hooks: { setCursor: [(p) => hover(p.cursor.idx ?? undefined)] },
      },
      [points.map((p) => p.day), points.map((p) => p.population)],
      node,
    )
    const observer = new ResizeObserver(() => plot.setSize(size()))
    observer.observe(node)
    return () => {
      observer.disconnect()
      plot.destroy()
    }
  }, [historyPlugins, points])
  return (
    <section className="settlement">
      <div className="an-tools">
        <strong>{base.name}の人口推移</strong>
        <span>
          {date(shown.day)}　{exact(shown.population)} 人
        </span>
      </div>
      {points.length > 1 ? (
        <div
          className="an-chart"
          aria-label={base.name + 'の居住人口'}
          ref={el}
        />
      ) : (
        <p className="an-note">2回目の記録から推移を表示します。</p>
      )}
      <div className="an-stocks">
        <div>
          <span>期間内の増減</span>
          <b>
            {points.length < 2
              ? '―'
              : exact(base.population - points[0].population) + ' 人'}
          </b>
        </div>
        <div>
          <span>記録開始</span>
          <b>{date(points[0].day)}</b>
        </div>
      </div>
      <p className="an-note">
        訪問者と船内の乗客は含みません。過去のセーブに拠点別人口の記録がない期間は表示しません。
      </p>
    </section>
  )
}
