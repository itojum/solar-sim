import { countryLimit } from './countryLimit'
import { usePages } from './Pages'
import { asteroids } from '../data/asteroids'
import { ArrowUpRight } from 'lucide-react'
import { parentOf } from '../data/moons'
import { environments } from '../data/environments'
import type { Base, World } from '../sim/types'
import { date, FlagName, names, planets } from './common'
import { compactAmount, creditAmount } from './credits'
import { thumbnail } from './Satellites'

type Props = {
  w: World
  byBody: boolean
  inspect: (key: string) => void
  goBase: (key: string) => void
}

// Planet and country directories include uninhabited worlds and merged
// countries. Their presence must not depend on current economic activity.
export function Directory({ w, byBody, inspect, goBase }: Props) {
  const groups = new Map<string, Base[]>()
  for (const b of Object.values(w.bases)) {
    if (b.status === 'abandoned') continue
    const key = byBody ? b.bodyId : b.ownerId
    const rows = groups.get(key) ?? []
    rows.push(b)
    groups.set(key, rows)
  }
  const people = (key: string) =>
    (groups.get(key) ?? []).reduce((n, b) => n + b.population, 0)
  const product = (key: string) =>
    (byBody ? w.bodyAccounts?.[key] : w.factions[key]?.accounts)?.gdp
  // Settled places lead; the rest keep their order from the Sun.
  const keys = [...(byBody ? planets : Object.keys(w.factions))].sort(
    (a, b) => (product(b) ?? 0) - (product(a) ?? 0) || people(b) - people(a),
  )
  const { rows: shown, pager } = usePages(
    keys,
    byBody ? '天体' : '国',
    byBody,
    byBody ? undefined : countryLimit(w),
  )
  const headings = byBody
    ? [
        '天体',
        '居住人口（人）',
        '名目GDP（Cr / 年）',
        '拠点数',
        '分類',
        '中心天体',
        '温度の目安',
        '拠点',
      ]
    : [
        '国',
        '居住人口（人）',
        '名目GDP（Cr / 年）',
        '拠点数',
        '状況',
        '成立',
        '首都',
        '拠点',
      ]
  return (
    <>
      {pager}
      <div className="an-scroll">
        <table className="subjectDirectory">
          <thead>
            <tr>
              {headings.map((h) => (
                <th key={h} className={/（|数/.test(h) ? 'figure' : undefined}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((key) => {
              const f = w.factions[key],
                central = parentOf(key)
              const rows = groups.get(key)
              const status = byBody
                ? central
                  ? '衛星'
                  : key === 'sun'
                    ? '恒星'
                    : asteroids[key]
                      ? '小惑星'
                      : key === 'pluto'
                        ? '準惑星'
                        : '惑星'
                : f.mergedInto
                  ? f.extinct
                    ? '消滅'
                    : '合併済み'
                  : f.overlordId
                    ? '属国'
                    : '独立国'
              return (
                <tr key={key}>
                  <td>
                    <button className="an-action" onClick={() => inspect(key)}>
                      {byBody ? (
                        <>
                          <i style={{ backgroundImage: thumbnail(key) }} />
                          {names[key]}
                        </>
                      ) : (
                        <FlagName f={f} />
                      )}
                      <ArrowUpRight size={14} />
                    </button>
                  </td>
                  <td className="figure">
                    {rows ? compactAmount(people(key)) : '―'}
                  </td>
                  <td className="figure">
                    {product(key) == null || !rows
                      ? '―'
                      : creditAmount(product(key)! * (w.usdPerCr ?? 1))}
                  </td>
                  <td className="figure">{rows?.length ?? 0}</td>
                  <td>{status}</td>
                  <td>
                    {byBody
                      ? key === 'sun'
                        ? '—'
                        : names[central ?? 'sun']
                      : date(f.founded)}
                  </td>
                  <td>
                    {byBody
                      ? environments[key].temp + ' °C'
                      : f.mergedInto
                        ? '—'
                        : (w.bases[f.capitalId]?.name ?? '—')}
                  </td>
                  <td>
                    {rows ? (
                      <div className="regionLinks">
                        {rows.slice(0, 3).map((b) => (
                          <button key={b.id} onClick={() => goBase(b.id)}>
                            {b.name}
                          </button>
                        ))}
                        {rows.length > 3 && (
                          <button onClick={() => inspect(key)}>
                            ほか{rows.length - 3}
                          </button>
                        )}
                      </div>
                    ) : (
                      'なし'
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </>
  )
}
