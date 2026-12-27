import { countryLimit } from './countryLimit'
import { usePages } from './Pages'
import { creditAmount, headcount, percentPoints } from './credits'
import { names } from './common'
import type { Base, World } from '../sim/types'

export function Regions({
  w,
  bases,
  byBody,
  market,
  inspect,
  goBase,
}: {
  w: World
  bases: Base[]
  byBody: boolean
  market: (id: string) => void
  inspect: (id: string) => void
  goBase: (id: string) => void
}) {
  const groups = new Map<string, Base[]>()
  for (const b of bases) {
    const k = byBody ? b.bodyId : b.ownerId
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k)!.push(b)
  }
  const total = bases.reduce((sum, b) => sum + b.population, 0)
  const rows = Array.from(groups, ([id, list]) => ({
    id,
    list,
    pop: list.reduce((sum, b) => sum + b.population, 0),
    credits: (key: 'real' | 'gdp') =>
      creditAmount(
        list.reduce((sum, b) => sum + (b.accounts?.[key] ?? 0), 0) *
          (w.usdPerCr ?? 1),
      ),
  })).sort((a, b) => b.pop - a.pop)
  const { rows: shown, pager } = usePages(
    rows,
    byBody ? '天体' : '国',
    byBody,
    byBody ? undefined : countryLimit(w),
  )
  if (!rows.length) return <p className="an-note">稼働中の拠点がありません。</p>
  return (
    <>
      {pager}
      <div className="an-scroll">
        <table>
          <thead>
            <tr>
              {[
                byBody ? '天体' : '国名',
                '居住人口',
                '人口比率',
                '名目GDP（Cr）',
                '実質GDP（Cr）',
                '稼働拠点',
                '地域市場',
              ].map((k) => (
                <th key={k}>{k}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map(({ id, list, pop, credits }) => (
              <tr key={id}>
                <td>
                  <button className="an-action" onClick={() => inspect(id)}>
                    {byBody ? names[id] : w.factions[id].name}
                  </button>
                </td>
                <td>{headcount(pop)}</td>
                <td>{total ? percentPoints((100 * pop) / total) : '―'}</td>
                <td>{credits('gdp')}</td>
                <td>{credits('real')}</td>
                <td>
                  <div className="regionLinks">
                    {list.slice(0, 4).map((b) => (
                      <button key={b.id} onClick={() => goBase(b.id)}>
                        {b.name}
                      </button>
                    ))}
                    {list.length > 4 && <span>ほか{list.length - 4}</span>}
                  </div>
                </td>
                <td>
                  <button
                    className="an-action"
                    aria-label={
                      (byBody ? names[id] : w.factions[id].name) +
                      'の地域市場を開く'
                    }
                    onClick={() => market(id)}
                  >
                    市場を開く
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
