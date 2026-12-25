import { siteLimit } from '../sim/environment'
import { Combo } from './Combo'
import { useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronsUpDown, Orbit } from 'lucide-react'
import { moons, parentOf } from '../data/moons'
import { environments } from '../data/environments'
import { radius } from '../render/physical'
import { settlement, conditions } from '../sim/environment'
import { bodies, resourceNames, resources, techNames } from '../sim/core'
import type { World } from '../sim/types'
import { amount, colors, names, planets } from './common'
import { periodLabel, thumbnail } from './Satellites'
import './atlas.css'

const ids = planets.filter((id) => parentOf(id))
const parents = [...new Set(ids.map((id) => parentOf(id)!))]
const modes = { colony: '有人居住', mine: '無人採掘', blocked: '技術不足' }
const titles = [
  '衛星',
  '親天体',
  '直径 km',
  '公転周期',
  '気温 °C',
  '重力 m/s²',
  '技術判定',
  '拠点',
  '人口',
  ...resources.map((r) => resourceNames[r]),
]
type Props = { w: World; initial?: string; inspect?: (id: string) => void }

export function SatelliteAtlas({ w, initial = '', inspect }: Props) {
  const [host, filter] = useState(initial),
    [nation, select] = useState(''),
    [mode, setMode] = useState('')
  const [sort, order] = useState({ col: -1, sign: 1 })
  const f = w.factions[nation] ?? Object.values(w.factions)[0]
  const rows = useMemo(() => {
    const bases = Object.values(w.bases).filter((b) => b.status !== 'abandoned')
    return ids.map((id) => {
      const parent = parentOf(id)!,
        sites = bases.filter((b) => b.bodyId === id)
      const pop = sites.reduce((a, b) => a + b.population, 0)
      const env = environments[id],
        tech = settlement(id, f)
      const missing = (['life', 'mining', 'terraform'] as const)
        .filter((t) => conditions[id][t] > f.tech[t])
        .map((t) => techNames[t] + ' Lv.' + conditions[id][t])
        .join('、')
      const values = [
        names[id],
        parents.indexOf(parent),
        2 * radius[id],
        moons[id]?.period ?? 27.32166,
        env.temp,
        env.gravity,
        ['colony', 'mine', 'blocked'].indexOf(tech),
        sites.length,
        pop,
        ...bodies[id].yield,
      ]
      return { id, parent, tech, sites, pop, env, values, missing }
    })
  }, [w, f])
  const visible = rows.filter(
    (r) => (!host || host === r.parent) && (!mode || mode === r.tech),
  )
  if (sort.col >= 0)
    visible.sort((a, b) => {
      const l = a.values[sort.col],
        r = b.values[sort.col]
      return (
        sort.sign *
        (typeof l === 'string'
          ? l.localeCompare(String(r), 'ja')
          : l - Number(r))
      )
    })
  const maxRadius = Math.max(1, ...visible.map((x) => radius[x.id]))
  const [hover, highlight] = useState('')
  const focus = visible.find((x) => x.id === hover)
  return (
    <section className="atlas">
      <div className="an-tools">
        <strong>
          <Orbit size={18} /> 衛星比較
        </strong>
        <label>
          惑星圏
          <Combo value={host} onChange={(e) => filter(e.target.value)}>
            <option value="">すべて</option>
            {parents.map((id) => (
              <option key={id} value={id}>
                {names[id]}
              </option>
            ))}
          </Combo>
        </label>
        <label>
          判定する国
          <Combo value={f.id} onChange={(e) => select(e.target.value)}>
            {Object.values(w.factions).map((n) => (
              <option key={n.id} value={n.id}>
                {n.name}
              </option>
            ))}
          </Combo>
        </label>
        <label>
          技術判定
          <Combo value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="">すべて</option>
            {Object.entries(modes).map(([key, val]) => (
              <option key={key} value={key}>
                {val}
              </option>
            ))}
          </Combo>
        </label>
        <span>
          {visible.length} / {ids.length} 衛星
        </span>
      </div>
      {visible.length ? (
        <>
          <div className="atlas-strip" onMouseLeave={() => highlight('')}>
            <div>
              {focus ? (
                <>
                  <b>{names[focus.id]}</b>　
                  {moons[focus.id]?.environment ?? '地球を巡る唯一の天然衛星。'}
                </>
              ) : (
                <>
                  直径の比較　同一縮尺{' '}
                  <small>
                    最大 {Math.round(maxRadius * 2).toLocaleString('ja-JP')} km
                  </small>
                </>
              )}
            </div>
            <div className="atlas-bodies">
              {visible.map(({ id }) => (
                <button
                  key={id}
                  title={names[id]}
                  aria-label={names[id] + 'を観察'}
                  onFocus={() => highlight(id)}
                  onBlur={() => highlight('')}
                  onMouseEnter={() => highlight(id)}
                  onClick={() => inspect?.(id)}
                >
                  <i
                    style={{
                      backgroundImage: thumbnail(id),
                      width: (radius[id] / maxRadius) * 94 + '%',
                    }}
                  />
                  <span>{names[id]}</span>
                </button>
              ))}
            </div>
          </div>
          <div className="atlas-tip">
            列名で並べ替え、衛星を選ぶと近接表示に移動します。資源は産出倍率です。技術判定には推進力・空き枠・備蓄を含みません。
          </div>
          <div className="an-scroll">
            <table>
              <thead>
                <tr>
                  {titles.map((title, col) => (
                    <th
                      key={title}
                      aria-sort={
                        col !== sort.col
                          ? 'none'
                          : sort.sign === 1
                            ? 'ascending'
                            : 'descending'
                      }
                    >
                      <button
                        onClick={() =>
                          order({
                            col,
                            sign:
                              sort.col === col ? -sort.sign : col >= 7 ? -1 : 1,
                          })
                        }
                      >
                        {title}
                        {sort.col !== col ? (
                          <ChevronsUpDown size={12} />
                        ) : sort.sign === 1 ? (
                          <ArrowUp size={12} />
                        ) : (
                          <ArrowDown size={12} />
                        )}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map(
                  ({ id, parent, sites, pop, env, tech, missing }) => (
                    <tr
                      key={id}
                      className={id === hover ? 'an-current' : ''}
                      onClick={() => inspect?.(id)}
                    >
                      <td>
                        <button>
                          <i style={{ backgroundImage: thumbnail(id) }} />
                          {names[id]}
                        </button>
                      </td>
                      <td>{names[parent]}</td>
                      <td>
                        {(radius[id] * 2).toLocaleString('ja-JP', {
                          maximumFractionDigits: 1,
                        })}
                      </td>
                      <td>{periodLabel(id)}</td>
                      <td>{env.temp}</td>
                      <td>{env.gravity}</td>
                      <td
                        className={'tech-' + tech}
                        title={
                          missing
                            ? '有人居住に不足　' + missing
                            : '有人居住の環境条件を満たしています'
                        }
                      >
                        {modes[tech]}
                      </td>
                      <td>
                        {sites.length} / {siteLimit(w, id)}
                      </td>
                      <td>{amount(pop)}</td>
                      {resources.map((key, k) => {
                        const rate = bodies[id].yield[k]
                        return (
                          <td
                            key={key}
                            style={{
                              background:
                                'linear-gradient(90deg,' +
                                colors[key] +
                                '35 ' +
                                Math.min(rate * 50, 100) +
                                '%,transparent 0) bottom left / 100% 4px no-repeat',
                            }}
                          >
                            {rate.toFixed(2)}
                          </td>
                        )
                      })}
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p className="an-empty">
          条件に合う衛星がありません。惑星圏か技術判定を変更してください。
        </p>
      )}
    </section>
  )
}
