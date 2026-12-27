import {
  farmTools,
  officeSystems,
  workstations,
  toolsAt,
  systemScope,
} from '../sim/workstations'
import { efficiencyLabel } from '../data/efficiency'
import { grade } from '../sim/quality'
import { factoryItems } from '../sim/factories'
import { buildMethods, products } from '../sim/products'
import { material } from '../sim/materialId'
import { Settings2, Recycle } from 'lucide-react'
import { tree } from '../data/technology'
import type { Base, Faction } from '../sim/types'
import { methodGroups, methodTech } from '../sim/methods'
import { techNames } from '../sim/core'
import { creditAmount, percentPoints } from './credits'
import { date } from './common'
import './productionMethod.css'

export function ProductionMethod({
  b,
  f,
  name,
  rate,
}: {
  b: Base
  f: Faction
  name: string
  rate: number
}) {
  const x = b.equipment?.[name],
    active = methodTech(b, name, f)
  const tools = toolsAt(b, name)
  const premium = name !== '農場' && !b.factories?.includes(name) && tools > 1
  const proposal = x?.trial ?? x?.offer
  return (
    <section className="methodPanel" aria-label="導入方式と設備更新">
      <div className="methodHeading">
        <Settings2 size={16} />
        <strong data-term="設備更新" tabIndex={0}>
          設備更新
        </strong>
        <span>{x?.reason ?? '初回決算待ち'}</span>
        {x?.commissioned != null && (
          <small>最終更新 {date(x.commissioned)}</small>
        )}
      </div>
      {x?.tools != null && (
        <div className="methodQuote">
          <span>
            作業設備　
            <b>
              {
                (name === '農場'
                  ? farmTools
                  : b.factories?.includes(name)
                    ? workstations
                    : officeSystems)[x.tools]
              }
            </b>
          </span>
          <span>
            {name === '農場'
              ? '1人当たり耕作面積'
              : b.factories?.includes(name)
                ? '加工能力'
                : premium
                  ? '設備による品質倍率の上限'
                  : '業務処理能力'}
            （標準比）　
            <b>{Math.round(100 * (premium ? systemScope(tools) : tools))}%</b>
          </span>
        </div>
      )}
      {b.factories?.includes(name) && (
        <>
          <div className="methodQuote">
            <span>
              操業の<b>{efficiencyLabel(x?.levels.automation ?? 1)}</b>
            </span>
            {factoryItems(name).includes(material) && (
              <span>
                建材の製法　<b>{buildMethods[b.buildMethod ?? 0].name}</b>
              </span>
            )}
          </div>
          <div className="methodFlow">
            {factoryItems(name).map((i) => (
              <div key={i}>
                <small>{products[i].name}・品質指数</small>
                <b>
                  生産 {Math.round(100 * grade(b, i))} ／ 在庫{' '}
                  {b.plant?.stock[i]
                    ? Math.round(100 * (b.plant.quality?.[i] ?? 1))
                    : '―'}
                </b>
              </div>
            ))}
          </div>
          <small>
            初期品質を100として、現在の設備で作る製品と輸入分を含む在庫平均を比較します。
          </small>
        </>
      )}
      <div className="methodFlow">
        {methodGroups(name).map((t) => {
          const current = active[t]
          return (
            <div key={t}>
              <small>{techNames[t]}</small>
              <b>{tree[t].levels[current - 1]}</b>
              {proposal?.branch === t && (
                <em>→ {tree[t].levels[proposal.level - 1]}</em>
              )}
            </div>
          )
        })}
      </div>
      {proposal && (
        <div className="methodQuote">
          {x?.trial && (
            <label>
              工事進捗{' '}
              <progress max={proposal.duration} value={proposal.done} />
              {percentPoints((proposal.done / proposal.duration) * 100)}
            </label>
          )}
          <span>
            投資総額 <b>{creditAmount(proposal.cost * rate)} Cr</b>
          </span>
          <span>
            標準工期 <b>{Math.ceil(proposal.duration)}期</b>
          </span>
          <span>
            採算差 / 30日{' '}
            <b>
              {proposal.improvement > 0 ? '+' : ''}
              {creditAmount(proposal.improvement * rate)} Cr
            </b>
          </span>
          <span>
            必要資材{' '}
            <b>
              金属 {creditAmount(proposal.metal)} ・ 電力{' '}
              {creditAmount(proposal.power)}
            </b>
          </span>
          <small>直近{x?.samples}期の実績から推計</small>
        </div>
      )}
    </section>
  )
}
export function SupplyCycle({ b }: { b: Base }) {
  const c = b.cycles
  if (!c || b.status === 'abandoned') return null
  return (
    <section className="methodPanel" aria-label="現地資源と生命維持">
      <div className="methodHeading">
        <Recycle size={16} />
        <strong>現地資源と生命維持</strong>
        <span>
          {c.load < 0.999 ? '水・電力不足で減産' : '資源循環設備の運転状況'}
        </span>
      </div>
      <div className="methodFlow">
        <div>
          <small>採水</small>
          <b>
            {b.kind === 'station'
              ? '補給船から受入'
              : c.ice
                ? '氷床掘削・精製'
                : '現地採水'}
          </b>
        </div>
        <div>
          <small>燃料</small>
          <b>
            {b.kind === 'station'
              ? '補給船から受入'
              : c.electrolysis
                ? '水の電気分解'
                : '現地精製'}
          </b>
        </div>
        {!b.unmanned && (
          <>
            <div>
              <small>農業</small>
              <b>{c.farm}</b>
              <span>肥料 {percentPoints(c.fertilizer * 100)}</span>
            </div>
            <div>
              <small data-term="水回収量" tabIndex={0}>
                水回収量 / 日
              </small>
              <b>{creditAmount(c.recycled)}</b>
              <span>回収上限 {percentPoints(c.waterRecovery * 100)}</span>
            </div>
            <div>
              <small data-term="酸素充足率" tabIndex={0}>
                酸素充足率
              </small>
              <b>{percentPoints(c.oxygenCoverage * 100)}</b>
              <span>再生 {creditAmount(c.oxygenReturned)} / 30日</span>
            </div>
          </>
        )}
      </div>
      <div className="methodQuote">
        <span>現地工程の投入 / 日</span>
        <span>
          水 <b>{creditAmount(c.waterInput)}</b>
        </span>
        <span>
          電力 <b>{creditAmount(c.powerInput)}</b>
        </span>
        {!b.unmanned && (
          <span>
            非常用酸素残量 <b>{creditAmount(c.oxygenReserve)}</b>
          </span>
        )}
      </div>
    </section>
  )
}
