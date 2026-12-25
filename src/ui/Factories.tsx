import { siteUnits } from '../sim/building'
import { SupplyCycle } from './ProductionMethod'
import { workRate, tightness } from '../sim/construction'
import { useState } from 'react'
import { Factory, Construction, ChevronRight } from 'lucide-react'
import { factorySlots, landUsed } from '../sim/factories'
import { factoryDelay } from '../sim/industrialPolicy'
import { products, productionRestriction } from '../sim/products'
import type { Base, Faction, FactoryProject, World } from '../sim/types'
import { itemCondition, facilityFor } from './factoryView'
import { industrySummary, shipyardRequirement } from '../sim/industry'
import { date } from './common'
import { Combo } from './Combo'
import './factories.css'

import { creditAmount as amount, percentPoints } from './credits'
type Site = { b: Base; f: Faction }
function FactoryCount({ b, f }: Site) {
  const slots = factorySlots(b, f)
  return (
    <span className="factoryCount">
      {b.factories?.length ?? '―'} 件
      <small>
        敷地 {landUsed(b).toFixed(1)} / {slots}
      </small>
    </span>
  )
}
function Policy({ b }: { b: Base }) {
  return (
    <span className={b.recovery ? 'factoryRecover' : ''}>
      {b.recovery ? '復旧優先' : '通常'}
    </span>
  )
}

const recoveryNote =
  '植民地と造船所を持つ国では、天体間の貨物船が180日間運航しないと、都市開発を抑えて造船部材の供給を優先します。'
function Recycling({ b, compact = false }: { b: Base; compact?: boolean }) {
  const r = b.recycling
  if (!r?.count) return compact ? '―' : null
  return (
    <div className="factoryRecycle">
      {!compact && <strong>船体の再資源化</strong>}
      <span>
        累計 {r.count} 隻 ・ 回収金属 {amount(r.metal)}
      </span>
      <span>
        直近 {date(r.last)} ・ {r.reason}
      </span>
    </div>
  )
}
function Projects({ b, f, compact }: Site & { compact?: boolean }) {
  const projects = b.factoryProjects ?? []
  if (!projects.length) return <Project b={b} f={f} compact={compact} />
  return (
    <>
      {projects.map((project) => (
        <Project
          key={project.name}
          b={b}
          f={f}
          compact={compact}
          project={project}
        />
      ))}
    </>
  )
}
function Project({
  b,
  f,
  compact = false,
  basic = false,
  project: plant,
}: Site & { compact?: boolean; basic?: boolean; project?: FactoryProject }) {
  const project = basic ? b.construction : plant
  const delay = basic ? undefined : factoryDelay(b, f, plant)
  if (!project)
    return delay ? (
      <span className="factoryLimit">
        {compact ? '' : '新設条件 ・ '}
        {delay}
      </span>
    ) : compact ? (
      '計画なし'
    ) : null
  const { name, months } = project
  const progress =
    'spentMonths' in project ? project.spentMonths : project.progress
  return (
    <div
      className={
        compact ? 'factoryProgress compactProgress' : 'factoryProgress'
      }
    >
      <div>
        <Construction size={16} />
        <b>{name}</b>{' '}
        {delay
          ? '工事中断'
          : 'standing' in project && project.standing
            ? '再開準備中'
            : '建設中'}{' '}
        <span>
          {+progress.toFixed(2)} / {amount(months)} 期
        </span>
      </div>
      <progress
        value={progress}
        max={Math.max(1, months)}
        aria-label={name + 'の建設進捗'}
      />
      {delay ? (
        <div className="factoryRecover">{delay}</div>
      ) : (
        <small>
          工事速度 {Math.round(100 * workRate(b))}%
          {tightness(b.labor) > 0 ? ' ・ 人手不足' : ''}
          {b.externalCapital ? ' ・ 投資設備あり' : ''}
        </small>
      )}
      {!compact && (
        <div className="factoryMaterials">
          必要な建材 <b>{amount(siteUnits(project))}</b>
        </div>
      )}
    </div>
  )
}

const pct = (n?: number) => percentPoints(n == null ? undefined : 100 * n)
function dockStatus(b: Base, f: Faction) {
  const state = b.businesses?.造船所?.state
  if (state === '閉鎖') return state
  return (
    shipyardRequirement(b, f) ??
    state ??
    (b.facilities[5]?.level ? '設置済み' : '設置可能')
  )
}

export function FactoryProfile({ b, f }: Site) {
  const p = industrySummary(b, f)
  const possible = products.filter(
    (_, i) => !productionRestriction(b, f, i),
  ).length
  return (
    <section className="factoryView">
      <div className="an-tools">
        <strong>
          <Factory size={18} />
          設備・建設計画
        </strong>
        <span>
          主産業　<b>{p.specialty}</b>
        </span>
        <span>
          現地生産可能　
          <b>
            {possible} / {products.length} 品目
          </b>
        </span>
        <span>
          産業政策　
          <Policy b={b} />
        </span>
      </div>
      <div className="factoryCapacity">
        <span>
          設備能力 <b>{amount(p.capacity)}</b>
        </span>
        <span>
          設備稼働率 <b>{pct(p.utilization)}</b>
        </span>
        <span>
          自動化率 <b>{pct(p.automation)}</b>
        </span>
        <span>
          維持費の充足率 <b>{pct(b.maintenancePaid)}</b>
        </span>
        {b.repairs && (
          <span>
            修繕用建材の充足率 <b>{pct(b.repairs.used / b.repairs.due)}</b>
          </span>
        )}
        <span>
          造船所{' '}
          <b>
            {dockStatus(b, f)} ・ 建造能力 {p.shipyards.toFixed(2)}
          </b>
        </span>
      </div>
      <SupplyCycle b={b} />
      {b.construction && <Project b={b} f={f} basic />}
      <Projects b={b} f={f} />
      <Recycling b={b} />
      <p className="an-note">
        設備能力は人口1,000人分の生産設備を1とする指数です。{recoveryNote}
      </p>
    </section>
  )
}

export function RegionalFacilities({
  w,
  bases,
  openBase,
}: {
  w: World
  bases: Base[]
  openBase: (id: string) => void
}) {
  const [selection, pick] = useState('')
  const item = selection === '' ? undefined : Number(selection)
  const recycled = bases.some((b) => b.recycling?.count)
  const active = bases.filter((b) => b.status !== 'abandoned')
  if (!active.length) return null
  return (
    <section className="factoryView">
      <div className="an-tools">
        <strong>
          <Factory size={18} />
          拠点別の設備・建設計画
        </strong>
        <Combo
          value={selection}
          aria-label="必要施設を調べる品目"
          onChange={(e) => pick(e.target.value)}
        >
          <option value="">設備・建設計画</option>
          {products.map((p, i) => (
            <option key={i} value={i} data-search={facilityFor(active[0], i)}>
              {p.name}
            </option>
          ))}
        </Combo>
        <span>
          建設中・中断中　
          {active.reduce(
            (n, b) =>
              n + (b.factoryProjects?.length ?? 0) + Number(!!b.construction),
            0,
          )}{' '}
          件
        </span>
        <span>復旧優先　{active.filter((b) => b.recovery).length} 拠点</span>
      </div>
      <div className="an-scroll" key={selection}>
        <table aria-label="拠点別の設備と建設計画">
          <thead>
            <tr>
              {[
                '拠点・主産業',
                '産業政策',
                ...(item == null
                  ? [
                      '工場・鉱山',
                      '設備能力',
                      '設備稼働率',
                      '自動化率',
                      '維持費の充足率',
                      '造船所の状態',
                    ]
                  : ['必要施設', '設置状況', '現在の生産条件', '直近の生産量']),
                '建設進捗・新設条件',
                ...(recycled ? ['船体の再資源化'] : []),
              ].map((t) => (
                <th key={t}>{t}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {active.map((b) => {
              const f = w.factions[b.ownerId]
              const row = item == null ? undefined : itemCondition(b, f, item)
              const p = industrySummary(b, f)
              return (
                <tr key={b.id}>
                  <td>
                    <button onClick={() => openBase(b.id)}>
                      {b.name}
                      <ChevronRight size={14} />
                    </button>
                    <small>{p.specialty}</small>
                  </td>
                  <td>
                    <Policy b={b} />
                  </td>
                  {row ? (
                    <>
                      <td>{row.factory ?? '対象外'}</td>
                      <td data-state={row.state}>{row.state}</td>
                      <td data-state={row.reason ? '不可' : '可能'}>
                        {row.reason ?? '現地生産可能'}
                      </td>
                      <td data-state={row.activity}>
                        {row.made != null && row.made > 0
                          ? amount(row.made)
                          : row.activity}
                      </td>
                    </>
                  ) : (
                    <>
                      <td>
                        <FactoryCount b={b} f={f} />
                      </td>
                      <td>{amount(p.capacity)}</td>
                      <td>{pct(p.utilization)}</td>
                      <td>{pct(p.automation)}</td>
                      <td>{pct(b.maintenancePaid)}</td>
                      <td>
                        {dockStatus(b, f)}
                        <small>建造能力 {p.shipyards.toFixed(2)}</small>
                      </td>
                    </>
                  )}
                  <td>
                    <SupplyCycle b={b} />
                    {b.construction && <Project b={b} f={f} compact basic />}
                    {(!b.construction ||
                      b.factoryProjects?.length ||
                      factoryDelay(b, f)) && <Projects b={b} f={f} compact />}
                  </td>
                  {recycled && (
                    <td>
                      <Recycling b={b} compact />
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="an-note">
        品目を選ぶと必要な施設と現地生産の条件を拠点別に比較できます。設備能力は人口1,000人分の生産設備を1とする指数です。
        {recoveryNote}
      </p>
    </section>
  )
}
