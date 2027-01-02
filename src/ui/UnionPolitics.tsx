import { useState } from 'react'
import { relationKey } from '../sim/core'
import type { World } from '../sim/types'
import { electorate, eligibleParties } from '../sim/unions'
import { Combo } from './Combo'
import { date } from './common'

export function UnionPolitics({ w, id }: { w: World; id: string }) {
  const [selected, choose] = useState('')
  const l = w.unionLedger
  if (!l) return null
  const decisions = (l.politics?.recent ?? [])
    .filter((d) => d.countries.includes(id))
    .reverse()
  const decision =
    decisions.find((d) => d.day + '-' + d.union === selected) ?? decisions[0]
  const name = (other: string) => w.factions[other]?.name ?? other
  const stops = Object.keys(w.factions).flatMap((other) => {
    const until = w.incidents?.suspendedUntil[relationKey(id, other)]
    return until !== undefined && until > w.day
      ? [name(other) + 'と' + date(until) + 'まで']
      : []
  })
  const rows = l.unions.filter((u) => u.members.some((m) => m.country === id))
  if (!rows.length && !decisions.length && !stops.length) return null
  return (
    <section className="ctBox">
      <h3>加盟審査と統合の見通し</h3>
      <p>
        上限は年次審査時の文化距離と地域への帰属意識で決まります。現在の段階より低くても、既存の権限は維持されます。
      </p>
      <div className="an-scroll">
        <table>
          <thead>
            <tr>
              <th>組織・共通地域</th>
              <th>資格</th>
              <th>上限</th>
              <th>結束度</th>
              <th>支持率</th>
              <th>発議の見通し</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((u) => {
              const state = l.politics?.reviews[u.id]
              const members = electorate(u, w.day)
              const ended =
                members.length < 2 ||
                !u.clauses.some((c) => eligibleParties(u, c, w.day).length)
              const status =
                u.level === 6
                  ? '連邦成立'
                  : ended
                    ? '満了・解散'
                    : members.includes(id)
                      ? '加盟中'
                      : '離脱済み'
              return (
                <tr key={u.id}>
                  <td>
                    {u.name}・{u.sharedRegion ?? '地域指定なし'}
                  </td>
                  <td>{status}</td>
                  <td>{state ? 'Lv.' + state.cap : '—'}</td>
                  <td>{state?.cohesion.toFixed(1) ?? '—'}</td>
                  <td>{state ? state.support.toFixed(1) + '%' : '—'}</td>
                  <td>
                    {!state || ended
                      ? '—'
                      : state.retryAfter && state.retryAfter > w.day
                        ? date(state.retryAfter) + '以降'
                        : u.level === 5
                          ? '連邦化審査'
                          : u.level === 1
                            ? '協力' + state.years + '年'
                            : state.progress + '/100'}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p>
        対外通商・指揮権・課税権は各分野で委任先を一つに限ります。競合する新たな委任は保留されます。条項は期間内の批准国だけに適用されます。
      </p>
      {stops.length > 0 && (
        <p>
          制裁採決により通商優遇を停止中（{stops.join('、')}
          ）。緊急の水・食料の無償救援は対象外です。
        </p>
      )}
      {decision && (
        <>
          <h3>採決と各国の判断</h3>
          <Combo
            aria-label="採決を確認する議案"
            value={decision.day + '-' + decision.union}
            onChange={(e) => choose(e.target.value)}
          >
            {decisions.map((d) => (
              <option key={d.day + '-' + d.union} value={d.day + '-' + d.union}>
                {date(d.day)}　{d.union}　{d.result}
              </option>
            ))}
          </Combo>
          <p>{decision.result}</p>
          <div className="an-scroll">
            <table>
              <thead>
                <tr>
                  <th>投票国</th>
                  <th>票の重み</th>
                  <th>判断と理由</th>
                </tr>
              </thead>
              <tbody>
                {decision.votes.map((v) => (
                  <tr key={v.country}>
                    <td>{name(v.country)}</td>
                    <td>{v.weight.toFixed(2)}%</td>
                    <td>{v.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}
