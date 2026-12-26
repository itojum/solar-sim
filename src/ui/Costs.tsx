import { eraOf, levelIn, maxLevel } from '../data/technology'
import { creditAmount as quantity } from './credits'
import { workRate, tightness } from '../sim/construction'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { industrySummary } from '../sim/industry'
import type { Goods, Base, Faction, Ship, Tech } from '../sim/types'
import {
  resources,
  resourceNames,
  techs,
  techNames,
  levelMark,
  levelName,
} from '../sim/core'
import { tree, missing, nextNode } from '../sim/technology'
import { monthlyMaintenance, nextInvestment } from '../sim/facilities'
import { siteUnits } from '../sim/building'
import { unitCredits, amount, goods, colors, date } from './common'
import './development.css'

function Cost({ cost }: { cost: Goods }) {
  return (
    <div className="costLines">
      {resources.map((r) => {
        const Icon = goods[r]
        return cost[r] > 0 ? (
          <span
            key={r}
            title={cost[r].toLocaleString('ja-JP', {
              maximumFractionDigits: 4,
            })}
          >
            <Icon color={colors[r]} />
            {resourceNames[r]} <b>{quantity(cost[r])}</b>
          </span>
        ) : null
      })}
    </div>
  )
}
type FleetPrice = { ship: Ship; rate: number }
function Hold({ ship: s, rate }: FleetPrice) {
  const h = s.freighter
  if (!h) return null
  const leg =
    h.leg === 'outbound' ? '往路' : h.leg === 'empty' ? '空荷回航' : '帰り荷'
  return (
    <section className="hold">
      <div className="pair">
        <b>{h.className}</b>
        <span>{leg}</span>
      </div>
      {(
        [
          ['重量', h.mass, h.maxMass],
          ['容積', h.volume, h.maxVolume],
        ] as const
      ).map(([label, used, total]) => (
        <div key={label}>
          <div className="pair">
            <span>
              {label}　{((used / total) * 100).toFixed(1)}%
            </span>
            <b>
              {used.toLocaleString('ja-JP', { maximumFractionDigits: 2 })} /{' '}
              {amount(total)}
            </b>
          </div>
          <progress aria-label={label + 'の使用率'} value={used} max={total} />
        </div>
      ))}
      <div className="pair">
        船体番号
        <b>
          {h.hullId ?? s.id} ・ 第{h.voyage ?? 1}往復
        </b>
      </div>
      {h.usage && (
        <>
          <div className="pair">
            出航時の船体健全度<b>{((1 - h.usage.wear) * 100).toFixed(1)}%</b>
          </div>
          <progress
            aria-label="出航時の船体健全度"
            value={1 - h.usage.wear}
            max={1}
          />
          <div className="pair">
            累計航行日数<b>{amount(h.usage.days)} 日</b>
          </div>
          <div className="pair">
            累計消費Δv<b>{h.usage.dv.toFixed(2)} km/s</b>
          </div>
          {h.service && (
            <div className="pair">
              今回の往復整備用金属
              <b>{quantity(h.service.materialsCr * rate)} Cr</b>
            </div>
          )}
        </>
      )}
      {!!s.contract?.sharedCr && (
        <div className="pair">
          帰り荷の復路費負担<b>{quantity(s.contract.sharedCr * rate)} Cr</b>
        </div>
      )}
      <div className="pair">
        復路の確保資材<b>{quantity(h.returnCr * rate)} Cr</b>
      </div>
      {h.leg === 'outbound' && s.returnRoute && (
        <div className="pair">
          復路の出航予定<b>{date(s.returnRoute.depart)}</b>
        </div>
      )}
      <small>
        {h.leg === 'outbound'
          ? '復路の資材は往路に計上済み。到着時に帰り荷を選びます。'
          : h.leg === 'empty'
            ? '帰り荷なし。往路で確保した資材を使います。'
            : '往路で確保した復路費の一部と、追加の運航費を帰り荷が負担します。'}
      </small>
    </section>
  )
}
export function FleetCost({ ship: s, rate }: FleetPrice) {
  return (
    <>
      <Hold ship={s} rate={rate} />
      {s.purpose && <p>{s.purpose}</p>}
      {s.quote && (
        <section className="accounts">
          <strong className="costHeading">
            出航時の見積もり{' '}
            <small>利益 {quantity(s.quote.net * rate)} Cr</small>
          </strong>
          <p>
            {resourceNames[s.quote.resource]} ・ 単価{' '}
            {unitCredits(s.quote.buyPrice, rate)} →{' '}
            {unitCredits(s.quote.sellPrice, rate)} Cr
          </p>
          {(
            [
              ['売上予想', s.quote.revenue],
              ['積荷の在庫原価', s.quote.procurement],
              ['燃料', s.quote.fuel],
              [
                (s.freighter?.voyage ?? 1) > 1 ? '船体整備' : '船体建造・整備',
                s.quote.depreciation,
              ],
              ['人件費', s.quote.wages],
              ['保険料', s.quote.insurance],
              ['その他の運航費', s.quote.operations],
            ] as const
          ).map(([label, n]) => (
            <div className="pair" key={label}>
              {label}
              <b>{quantity(n * rate)} Cr</b>
            </div>
          ))}
          <p>到着時の現地単価と受取量で精算します。</p>
        </section>
      )}
      {s.cost && s.freighter?.leg !== 'empty' && (
        <section className="accounts">
          <strong className="costHeading">
            {s.freighter?.leg === 'backhaul'
              ? '復路の追加運航費'
              : '建造・運航費'}{' '}
            <small>積荷を除く</small>
          </strong>
          <Cost cost={s.cost} />
          {s.returnCost && (
            <>
              <p>うち復路の予算</p>
              <Cost cost={s.returnCost} />
            </>
          )}
        </section>
      )}
    </>
  )
}
export function FacilityCost({ b, f }: { b: Base; f: Faction }) {
  if (b.status === 'abandoned') return null
  const plant = industrySummary(b, f)
  const next = b.construction ?? nextInvestment(b, f),
    last = b.lastInvestment
  return (
    <>
      <section className="accounts">
        <strong className="costHeading">
          工業設備 <small>{plant.specialty}</small>
        </strong>
        <div className="pair">
          設備能力<b>{quantity(plant.capacity)}</b>
        </div>
        <div className="pair">
          稼働率 / 自動化率
          <b>
            {Math.round(plant.utilization * 100)}% /{' '}
            {Math.round(plant.automation * 100)}%
          </b>
        </div>
        <p>工業用資源の投入量 / 日</p>
        <Cost cost={plant.inputs} />
        <p>生産量 / 日</p>
        <Cost cost={plant.output} />
      </section>
      <section className="accounts">
        <strong className="costHeading">
          施設の維持・建設費{' '}
          <small>
            {b.maintenancePaid !== undefined
              ? '充足率 ' + Math.round(100 * b.maintenancePaid) + '%'
              : ''}
          </small>
        </strong>
        <p>維持に必要な資源（30日分）</p>
        <Cost cost={b.maintenance ?? monthlyMaintenance(b, f)} />
        {b.repairs && (
          <p>
            修繕に使う建材（30日分） <b>{quantity(b.repairs.due)}</b> ・ 充足率{' '}
            {Math.round((100 * b.repairs.used) / b.repairs.due)}%
          </p>
        )}
        {next && (
          <>
            <p>
              {b.construction ? '建設中' : '次の投資候補'} ・ {next.name}{' '}
              {next.capacityAdded > 0
                ? '＋' + amount(next.capacityAdded) + '人'
                : ''}
              <br />
              総工費 ／ {+next.spentMonths.toFixed(2)} / {next.months} 期
            </p>
            <p>
              工事速度 {Math.round(100 * workRate(b))}%
              {tightness(b.labor) > 0 ? ' ・ 人手不足' : ''}
              {b.externalCapital ? ' ・ 投資設備あり' : ''}
            </p>
            <p>
              必要な建材 <b>{quantity(siteUnits(next))}</b>
              {b.kit ? '（入植時の持ち込み ' + quantity(b.kit) + '）' : ''}
            </p>
          </>
        )}
        {b.homesite && (
          <p>
            並行する住宅工事 ・ {b.homesite.name} ＋
            {amount(b.homesite.capacityAdded)}人<br />
            {+b.homesite.spentMonths.toFixed(2)} / {b.homesite.months} 期 ・
            必要な建材 <b>{quantity(siteUnits(b.homesite))}</b>
          </p>
        )}
        {b.slipway && (
          <p>
            並行する造船所の工事 ・ 船台 ＋{b.slipway.slips}本
            <br />
            {+b.slipway.spentMonths.toFixed(2)} / {b.slipway.months} 期 ・
            必要な建材 <b>{quantity(siteUnits(b.slipway))}</b>
          </p>
        )}
        {last && (
          <>
            <p>
              直近の完成 ・ {last.name}（{date(last.day)}）
            </p>
            {last.units !== undefined ? (
              <p>
                使った建材 <b>{quantity(last.units)}</b>
              </p>
            ) : (
              <Cost cost={last.cost} />
            )}
          </>
        )}
      </section>
    </>
  )
}
export function Technology({
  f,
  inspect,
}: {
  f: Faction
  inspect: (field: Tech) => void
}) {
  const t = f.project
  return (
    <>
      <h3>
        実用技術
        <span>
          {techs.reduce((n, k) => n + f.tech[k], 0)} /{' '}
          {techs.reduce((n, k) => n + maxLevel(k), 0)}
        </span>
      </h3>
      {t && f.tech[t] < maxLevel(t) && (
        <div className="researchProject">
          研究中 ・ {nextNode(f, t)?.title}{' '}
          <b>{Math.min(100, Math.floor(f.research * 100))}%</b>
          <progress value={f.research} max={1} />
        </div>
      )}

      {techs.map((k) => (
        <button key={k} className="factionRow" onClick={() => inspect(k)}>
          {techNames[k]}{' '}
          <time>
            {k === 'automation' ? '' : 'Lv.' + f.tech[k] + '　'}
            {tree[k].levels[f.tech[k] - 1]}
          </time>
          <ChevronRight />
        </button>
      ))}
    </>
  )
}
export function TechPage({
  f,
  field,
  back,
}: {
  f: Faction
  field: Tech
  back: () => void
}) {
  const item = tree[field],
    level = f.tech[field],
    req = missing(f, field)
  return (
    <>
      <button className="return" onClick={back}>
        <ChevronLeft />
        {f.name}に戻る
      </button>
      <h3>
        {techNames[field]}
        <span>{levelMark(field, level)}</span>
      </h3>
      <p>{item.effect}</p>
      {item.levels.map((label, i) => (
        <div className="pair" key={label}>
          {levelMark(field, i + 1)}
          <b
            style={{
              color:
                i + 1 === level
                  ? 'var(--accent)'
                  : i + 1 > level
                    ? 'var(--muted)'
                    : undefined,
            }}
          >
            {label}
            {i + 1 === level ? '（現在）' : ''}
          </b>
        </div>
      ))}
      {level < maxLevel(field) && (
        <p>
          次段階 ・ {item.levels[level]}
          <br />
          {req.length
            ? '必要技術 ・ ' +
              req
                .map((j) =>
                  levelName(j, levelIn(j, eraOf(field, level + 1) - 1)),
                )
                .join('、')
            : '研究条件を達成'}
        </p>
      )}
      {f.project === field && level < maxLevel(field) && (
        <div className="researchProject">
          研究中 ・ {Math.min(100, Math.floor(f.research * 100))}%
          <progress value={f.research} max={1} />
        </div>
      )}
    </>
  )
}
