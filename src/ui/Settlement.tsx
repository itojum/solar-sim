import { OrbitalColony } from './OrbitalColony'
import { LocalLevels } from './Services'
import { Demography } from './Demography'
import { Frontier } from './Frontier'
import { AdvancedPower } from './AdvancedPower'
import { Institutions } from './Institutions'
import { Movement } from './Observation'
import { creditAmount, headcount, percentPoints } from './credits'
import { Living } from './Living'
import { useMemo } from 'react'
import { LineChart } from './LineChart'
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
import { foodOutlook, localShelfLife } from '../sim/spoilage'
import { START_DAY, YEAR, resources, resourceNames } from '../sim/core'
import { upkeepFactor } from '../sim/vintage'
import { statusNames, canExport, canGrow, canTour } from '../sim/stability'
import { colors, date, FlagName, goods, names } from './common'
import { Part } from './Part'
import { Note } from './Note'
import { fineAmount, remaining } from './credits'
import './settlement.css'

type Subject = { save: Save; base: Base }
type Go = (id: string) => void
const exact = (n: number) => Math.round(n).toLocaleString('ja-JP')
const quantity = creditAmount
const pct = (n: number) => percentPoints(n * 100)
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
const daysLeft = (stock: number, daily: number) =>
  daily > 0 ? remaining(stock / daily) : '―'
const flow = fineAmount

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
  const h = b.housing
  const loan = f.bank?.book.find((x) => x.home && x.base === b.id)
  const cr = (value: number) => fineAmount(value * (w.usdPerCr ?? 1)) + ' Cr'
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
            住宅の定員 <b title={exact(b.capacity)}>{headcount(b.capacity)}</b>
          </span>
          {h && (
            <>
              <span>
                家賃（1人・30日） <b>{cr(h.rent)}</b>
              </span>
              <span>
                住宅価格（1人分） <b>{cr(h.price)}</b>
              </span>
              <span>
                空室率 <b>{pct(h.vacant)}</b>
              </span>
              <span>
                基準月給に対する家賃 <b>{pct(h.burden)}</b>
              </span>
              <span>
                持ち家率 <b>{pct(h.ownership)}</b>
              </span>
              <span>
                帰属家賃（30日） <b>{cr(h.imputed)}</b>
              </span>
              <span>
                民間建設中 <b>{headcount(h.pending)}人分</b>
              </span>
              <span>
                住宅ローン残高 <b>{cr(loan?.balance ?? 0)}</b>
              </span>
              <span>
                連続延滞 <b>{loan?.missed ?? 0}四半期</b>
              </span>
              <span>
                過密人口{' '}
                <b>
                  {headcount(
                    Math.max(
                      0,
                      b.population + (b.visitors ?? 0) - usableCapacity(b, f),
                    ),
                  )}
                </b>
              </span>
            </>
          )}
          {b.households?.recoveredMetal != null && (
            <span>
              家庭用品からの金属回収（直近30日）{' '}
              <b>{fineAmount(b.households.recoveredMetal)} 単位</b>
            </span>
          )}
          {b.vintage && b.vintage.housing.units > 0 && (
            <span>
              住宅の平均築年数
              <b>
                {((b.vintage.day - b.vintage.housing.built) / YEAR).toFixed(1)}
                年
              </b>
              （維持費 +
              {Math.round(
                100 * (upkeepFactor(b.vintage, b.vintage.housing) - 1),
              )}
              %）
            </span>
          )}
          <span>
            実効定員{' '}
            <b title={exact(usableCapacity(b, f))}>
              {headcount(usableCapacity(b, f))}
            </b>
          </span>
          <span>
            持続可能な住宅容量の目安{' '}
            <b>{Number.isFinite(housing) ? headcount(housing) : '上限なし'}</b>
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
              // Stored food runs out sooner than plain division suggests.
              const lasting = (daily: number) =>
                daily > 0
                  ? daysLeft(
                      r === 'food'
                        ? foodOutlook(stock, daily, localShelfLife(b)).days
                        : stock / daily,
                      1,
                    )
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
                  <td title={exact(stock)}>{flow(stock)}</td>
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
      <Note>
        {housing != null &&
          '実効定員には住宅と土地の上限、修繕状態、地域インフラの充足度が影響します。'}{' '}
        現地生産上限は現在の条件での目安です。実生産と実消費は直近の集計期間の日平均です。腐敗した食料と、不足時に食べた加工食品は、食料の実消費に含みません。食料の残り日数は、収穫から1年で腐るため最長365日です。自給率は現地生産量を必要量で割った値です。物資不足で実消費が減っても、必要量には現在の基礎需要と直近の工業投入量の合計を最低限見込みます。無人採掘は基礎需要を含む投入量と基礎需要の大きい方を使います。備蓄の残り日数は輸送が止まった場合に、必要量を何日分まかなえるかの試算です。
      </Note>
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
      <Part name="概況">
        <div className="an-tools">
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
            <b title={exact(b.population)}>{headcount(b.population)}</b>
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
        <OrbitalColony w={w} b={b} />
        <Movement w={w} b={b} />
        <Living bases={[b]} rate={w.usdPerCr ?? 1} />
      </Part>
      <Part name="人口">
        {b.population && active ? (
          <Demography w={w} bases={[b]} />
        ) : (
          <p className="an-note">居住者はいません。</p>
        )}
      </Part>
      <Part name="生活維持">
        <LifeSupport save={save} base={b} />
        <AdvancedPower w={w} b={b} />
        <Frontier w={w} b={b} />
      </Part>
      <Part name="環境・制度">
        <div className="settlementGrid">
          <section>
            <h3>
              <UsersRound />
              居住環境
            </h3>
            <Values
              rows={[
                ['設立日', date(b.founded)],

                ['訪問者', headcount(b.visitors ?? 0)],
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
        <LocalLevels w={w} b={b} />
        <Institutions w={w} b={b} />
      </Part>
    </div>
  )
}

export function BasePopulation({ save, base }: Subject) {
  const homes = useMemo(
    () =>
      save.series.flatMap((s) => {
        const h = s.housing?.[base.id]
        return h && s.day >= base.founded
          ? [{ day: s.day, rent: h[0], price: h[1], vacant: h[2] }]
          : []
      }),
    [save, base],
  )
  const points = useMemo(() => {
    const samples: { day: number; population: number }[] = []
    for (const s of save.series) {
      const population = s.basePopulation?.[base.id]
      if (
        population == null ||
        s.day < base.founded ||
        (!save.annualView && s.day >= save.world.day) ||
        s.day <= (samples.at(-1)?.day ?? -Infinity)
      )
        continue
      samples.push({ day: s.day, population })
    }
    if (!save.annualView || !samples.length)
      samples.push({
        day: save.world.day,
        population: Math.round(base.population),
      })
    return samples
  }, [save, base])
  const { days, lines } = useMemo(
    () => ({
      days: points.map((p) => p.day),
      lines: [
        {
          key: 'population',
          name: '居住人口',
          label: '居住人口',
          color: '#5bd9ff',
          values: points.map((p) => p.population),
        },
      ],
    }),
    [points],
  )
  return (
    <section className="settlement">
      <LineChart
        title="人口の推移"
        unit="人"
        days={days}
        lines={lines}
        format={headcount}
        integer
        waiting="2回目の記録から推移を表示します。"
      />
      {homes.length > 0 &&
        (['rent', 'price', 'vacant'] as const).map((key) => {
          const label = {
            rent: '家賃（1人・30日）',
            price: '住宅価格（1人分）',
            vacant: '空室率',
          }[key]
          const scale = key === 'vacant' ? 100 : (save.world.usdPerCr ?? 1)
          return (
            <LineChart
              key={key}
              title={label}
              unit={key === 'vacant' ? '%' : 'Cr'}
              days={homes.map((h) => h.day)}
              lines={[
                {
                  key,
                  name: label,
                  label,
                  color: '#5bd9ff',
                  values: homes.map((h) => h[key] * scale),
                },
              ]}
              format={quantity}
              waiting="2回目の記録から推移を表示します。"
            />
          )
        })}
      <p className="an-note">
        訪問者と船内の乗客は含みません。過去のセーブに拠点別人口の記録がない期間は表示しません。
      </p>
    </section>
  )
}
