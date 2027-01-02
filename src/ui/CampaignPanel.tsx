import type { World } from '../sim/types'
import { date, names } from './common'

export function CampaignPanel({ w }: { w: World }) {
  const country = (id: string) => w.factions[id]?.name ?? id
  if (!w.wars.length) return null
  return (
    <section className="ctBox">
      <h3>
        交戦中の戦域 <span>{w.wars.length}件</span>
      </h3>
      {w.wars.map((war) => {
        const c = war.campaign
        if (!c) return null
        const target = w.bases[war.targetId]
        return (
          <section key={c.id}>
            <h4>
              {country(war.attacker)} → {country(war.defender)}　{target.name}
            </h4>
            <p>
              {names[target.bodyId] ?? target.bodyId}・
              {target.kind === 'station' ? '軌道' : '地表'}　{war.cause}　戦争ID{' '}
              {c.conflict ?? c.id}
            </p>
            <dl>
              {c.participants.map((p) => {
                const entry = c.chain?.entries.find(
                  (e) => e.country === p.country,
                )
                const parent = c.chain?.entries.find(
                  (e) => e.id === entry?.parent,
                )
                const order = c.orders.find((o) => o.country === p.country)
                const eta = order && w.ships[order.ship]?.route?.arrive
                const pass = order?.transit
                return (
                  <div key={p.country}>
                    <dt>
                      {country(p.country)}・
                      {p.side === 'attacker' ? '開戦側' : '防衛側'}
                    </dt>
                    <dd>
                      {date(p.joined)} 参戦　{p.reason}
                      {entry?.clause && <>　発動条項 {entry.clause}</>}
                      {entry && (
                        <>
                          　親事件{' '}
                          {parent
                            ? country(parent.country) + 'の' + parent.reason
                            : entry.reason === '中立侵害'
                              ? '無許可の進入'
                              : '先制攻撃'}
                        </>
                      )}
                      {p.settled !== undefined
                        ? '　' + date(p.settled) + ' 個別講和'
                        : order?.arrived !== undefined
                          ? '　' + date(order.arrived) + ' 到着'
                          : eta !== undefined
                            ? '　' + date(eta) + ' 到着予定'
                            : order
                              ? '　展開中'
                              : '　派遣なし'}
                      {pass && (
                        <>
                          　{w.bases[pass.port]?.name} {pass.decision}
                          {pass.entered !== undefined ? '（進入済み）' : ''}
                        </>
                      )}
                    </dd>
                  </div>
                )
              })}
            </dl>
            {!!c.chain?.held.length && (
              <p>
                両陣営からの招集で保留　{c.chain.held.map(country).join('・')}
              </p>
            )}
          </section>
        )
      })}
    </section>
  )
}
