import { BatteryCharging, Orbit } from 'lucide-react'
import type { Base, World } from '../sim/types'
import {
  energyEvidence,
  materials,
  phases,
  projects,
} from '../data/engineering'
import { creditAmount as n, percentPoints } from './credits'
import './productionMethod.css'

const pct = (v: number) => percentPoints(100 * v)

export function AdvancedPower({
  w,
  b,
}: {
  w: Pick<World, 'usdPerCr'>
  b: Base
}) {
  const g = b.grid,
    x = b.works,
    c = b.climate
  const current = x?.job && projects[x.job]
  const active = b.status !== 'abandoned'
  if (!g) return null
  const evidence = energyEvidence[g.tech - 1] ?? energyEvidence[0]
  const output = Math.max(0, b.normalEnergy + b.energyDelta)
  const limit = !active
    ? '停止中'
    : !b.normalEnergy
      ? '発電設備の停止'
      : g.thermal < 0.995
        ? '放熱不足で出力制限'
        : g.industrialLimit < 0.995
          ? '生活用の電力を優先'
          : output < g.load
            ? b.stock.energy
              ? 'エネルギー在庫で補完'
              : '電力供給不足'
            : '通常運転'
  return (
    <>
      <section className="methodPanel" aria-label="電力・蓄電・排熱">
        <div className="methodHeading">
          <BatteryCharging size={18} />
          <strong>電力・蓄電・排熱</strong>
          <span>{limit}</span>
          <span>
            {evidence.name} ·{' '}
            <a
              aria-label={evidence.name + 'の参考資料'}
              style={{ color: 'var(--an-active)' }}
              href={evidence.url}
              target="_blank"
              rel="noreferrer"
            >
              {evidence.evidence}
            </a>
          </span>
          <small>
            {materials[g.material]} · 保守 {pct(g.maintenance)}
          </small>
        </div>
        {active && (
          <>
            <div className="methodFlow">
              <div>
                <small>日平均の供給電力</small>
                <b>{n(output)} MW</b>
                <span>需要 {n(g.load)} MW</span>
              </div>
              <div>
                <small data-term="太陽光・軌道発電" tabIndex={0}>
                  太陽光・軌道発電
                </small>
                <b>{n(g.solar)} MW</b>
                <span>日射 {n(g.irradiation)} W/m²</span>
              </div>
              <div>
                <small>燃料・その他の発電</small>
                <b>{n(g.firm)} MW</b>
                <span>
                  {g.tech === 5 && b.kind !== 'city'
                    ? '核融合用水 ' + n(g.feed)
                    : '炉心用核燃料 ' + n(g.nuclear)}
                </span>
              </div>
              <div>
                <small>蓄電量 / 容量（MWh）</small>
                <b>
                  {n(24 * g.charge)} / {n(24 * g.capacity)}
                </b>
                <span data-term="往復効率" tabIndex={0}>
                  往復効率 {pct(g.efficiency ** 2)}
                </span>
              </div>
              <div>
                <small>充電 / 放電上限（MW）</small>
                <b>
                  {n(g.inputMW)} / {n(g.outputMW)}
                </b>
                <span>
                  {g.backup < 0 ? '正味充電' : '正味放電'}{' '}
                  {n(Math.abs(g.backup * 24))} MWh
                </span>
              </div>
              <div>
                <small data-term="放熱上限" tabIndex={0}>
                  放熱上限
                </small>
                <b>{n(g.heatMW)} MW</b>
                <span>
                  {n(g.area)} m² · {n(g.temperature)} K
                </span>
              </div>
            </div>
            <div className="methodQuote">
              蓄電池は日内の需給差を吸収します。売買できるエネルギー在庫は別に集計し、1単位を24
              MWhとして換算します。
            </div>
          </>
        )}
      </section>
      {x && (
        <section className="methodPanel" aria-label="環境改変と大規模建設">
          <div className="methodHeading">
            <Orbit size={17} />
            <strong data-term="環境改変と大規模建設" tabIndex={0}>
              環境改変と大規模建設
            </strong>
            <span>{active ? x.reason : '放棄・劣化中'}</span>
            <small>設備健全度 {pct(x.condition)}</small>
          </div>
          {current && (
            <div className="methodQuote">
              <label>
                {current.name} <progress max={current.months} value={x.done} />
                {pct(x.done / current.months)}
              </label>
              <small>累計建設費 {n(x.spent * (w.usdPerCr ?? 1))} Cr</small>
            </div>
          )}
          <div className="methodFlow">
            {phases.map((id) => (
              <div key={id}>
                <small>{projects[id].name}</small>
                <b>
                  {x.installed[id]} / {projects[id].max} 区画
                </b>
                <span>
                  {projects[id].evidence} ·{' '}
                  <a
                    style={{ color: 'var(--an-active)' }}
                    href={projects[id].url}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={
                      projects[id].name + 'の参考資料 ' + projects[id].source
                    }
                    title={projects[id].source}
                  >
                    参考資料
                  </a>
                </span>
              </div>
            ))}
          </div>
          <div className="methodQuote">
            建設投入累計　金属 {n(x.metal)}　エネルギー {n(x.power)}　輸送燃料{' '}
            {n(x.transport)}
          </div>
          {c && (
            <div className="methodQuote">
              広域環境の変化　酸素 +{n(c.oxygen * 1e5)} Pa　窒素 +
              {n(c.nitrogen * 1e5)} Pa　保水量 +{n(c.water)}　昇温 +
              {n(Math.min(45, c.warming / Math.max(0.2, g.au ** 2)))} ℃
            </div>
          )}
        </section>
      )}
    </>
  )
}
