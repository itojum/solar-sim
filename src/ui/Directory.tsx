import { asteroids } from '../data/asteroids'
import { ArrowUpRight } from 'lucide-react'
import { parentOf } from '../data/moons'
import { environments } from '../data/environments'
import type { Base, World } from '../sim/types'
import { date, FlagName, names, planets } from './common'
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
  const keys = byBody ? planets : Object.keys(w.factions)
  const headings = byBody
    ? ['天体', '分類', '中心天体', '温度の目安', '拠点']
    : ['国', '成立', '状況', '首都', '拠点']
  return (
    <div className="an-scroll">
      <table className="subjectDirectory">
        <thead>
          <tr>
            {headings.map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {keys.map((key) => {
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
                <td>{byBody ? status : date(f.founded)}</td>
                <td>
                  {byBody
                    ? key === 'sun'
                      ? '—'
                      : names[central ?? 'sun']
                    : status}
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
                      {rows.map((b) => (
                        <button key={b.id} onClick={() => goBase(b.id)}>
                          {b.name}
                        </button>
                      ))}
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
  )
}
