import { plotsText } from '../sim/plotRecords'
import { groupRoot } from '../sim/companyGroups'
import { completeValues, companyKeys, companyAxes, companyPosition } from '../sim/companyValues'
import type { Base, World } from '../sim/types'
import { date } from './common'
import { fineAmount } from './credits'
export function CompanyPanel({
  world,
  b,
  name,
}: {
  world: World
  b: Base
  name: string
}) {
  const p = b.plots?.[name]
  if (!p) return null
  const cr = (v: number) => fineAmount(v * (world.usdPerCr ?? 1)) + ' Cr'
  return (
    <section aria-label="区画と専門企業">
      <h4>設備の所有と操業</h4>
      <p>
        操業可能 {Math.round(p.active * 100)}% ・ 共同借入 {cr(p.pledged)}
      </p>
      {p.lots.map((l) => {
        const f = world.companies?.[l.owner]
        const root = f && groupRoot(world, f)
        const v = completeValues(world.seed, f?.id ?? b.id + '/' + p.item, f?.values)
        const branch = f?.branches.find(
          (r) => r.base === b.id && r.name === name,
        )
        return (
          <div key={l.owner}>
            <strong>
              {f
                ? (f.identity?.name ?? f.specialty + '社') + ' ' + f.id
                : '組合'}
              　{Number((l.units * 10).toPrecision(3))}% {l.stopped ? '停止中' : ''} {l.method && !l.stopped ? '・' + l.method : ''}
            </strong>
            {(f || (p.item >= 15 && p.lots.length > 1)) && (
              <div className="traitList">
                <strong>経営の気質　− 革新 ／ ＋ 保守</strong>
                {companyKeys.map(key => {
                  const [low, high, hint] = companyAxes[key]
                  const value = companyPosition(v, key)
                  const lean = Math.round((value - 50) * 2)
                  return (
                    <div key={key} title={hint} tabIndex={0} aria-label={hint}>
                      <span className={lean < 0 ? 'on' : ''}>−{low}</span>
                      <i aria-hidden="true">
                        <i style={{
                          background: world.factions[f?.country ?? b.ownerId]?.color ?? 'currentColor',
                          left: Math.min(50, value) + '%',
                          width: Math.abs(value - 50) + '%',
                        }} />
                      </i>
                      <span className={lean > 0 ? 'on' : ''}>＋{high}</span>
                      <b>{lean ? (lean > 0 ? '+' : '') + lean : '中間'}</b>
                    </div>
                  )
                })}
              </div>
            )}
            {f && <p>経営者 第{f.management?.generation ?? 1}代
              {f.management && ' ／ 就任 ' + date(f.management.since)}</p>}
            <p>
              直近決算の生産 {fineAmount(l.made)} ・ 売上 {cr(l.sales)} ・ 損益{' '}
              {cr(l.result)}
            </p>
            {l.operating && (
              <p>
                運転借入 {cr(l.operating.balance)}
                {!!l.operating.missed && (
                  <> ／ 延滞 {l.operating.missed}四半期</>
                )}
              </p>
            )}
            {branch && (
              <p>
                自社増設簿価 {cr(l.equipment?.value ?? 0)} ／ 運転留保{' '}
                {cr(branch.working ?? l.employer?.reserves ?? 0)} ／ 現地借入{' '}
                {cr(branch.finance?.balance ?? 0)} ／ 返済留保{' '}
                {cr(branch.finance?.held ?? 0)}
                {!!branch.finance?.missed && (
                  <> ／ 延滞 {branch.finance.missed}四半期</>
                )}
              </p>
            )}
            {p.accounts?.[l.owner] && (
              <p>
                自社製品在庫 {fineAmount(p.accounts[l.owner].stock)}（
                {cr(p.accounts[l.owner].value)}） ／ 輸送中{' '}
                {fineAmount(p.accounts[l.owner].afloat)}（
                {cr(p.accounts[l.owner].transit)}） ／ 当期原料{' '}
                {cr(p.accounts[l.owner].inputCost ?? 0)} ／ 累計納入{' '}
                {fineAmount(p.accounts[l.owner].delivered ?? 0)} ／ 未受領{' '}
                {fineAmount(p.accounts[l.owner].refused ?? 0)}
              </p>
            )}
            {f && (
              <>
                <p>
                  {f.identity && (
                    <>
                      {f.identity.reading} ／ 創業者 {f.identity.founder}{' '}
                      ／{' '}
                    </>
                  )}
                  本社・創業地 {f.identity?.city ?? world.bases[f.home]?.name}{' '}
                  ／ 創業 {f.founded == null ? '不明' : date(f.founded)} ／
                  出資者 創業地の{f.specialty}組合
                </p>
                {root && root !== f && (
                  <p title="地上の原料調達で同じグループの企業を優先。支払額は変わりません。">
                    {root.identity?.name ?? root.id}グループ（{f.group?.equity ? '出資参加' : '分社'}）
                  </p>
                )}
                {f.group === null && <p>グループから独立済み</p>}
                <p>
                  信頼 {(f.trust?.score ?? 50).toFixed(2)} / 100（中立50・四半期更新）
                </p>
                <p>
                  当期の給与上乗せ額（支給予定） {cr(l.premium ?? 0)} ／ 累計地域支援 {cr(f.relief ?? 0)}
                </p>
                <p>
                  繁栄度{' '}
                  {f.score == null
                    ? '判定保留（12期・同業3社以上で比較）'
                    : f.score + ' / 100 ・ ' + f.reason}
                </p>
                <p>
                  増設 {f.extensions ?? 0}回 ／ 少数出資 {f.minorities ?? 0}件
                </p>
                {f.stake && (
                  <p>
                    無議決権の出資者 {f.stake.holder} ・ 払込 {cr(f.stake.paid)}{' '}
                    ・ 累計配当 {cr(f.stake.dividends)}
                  </p>
                )}
                <p>
                  本社借入 {cr(f.debt ?? 0)} ／ 延滞元本 {cr(f.overdue ?? 0)} ／
                  全社累計利息 {cr(f.interest ?? 0)} ／ 貸倒{' '}
                  {cr(f.defaulted ?? 0)}
                </p>
                <p>
                  本社資金 {cr(f.cash)} ・ 累計投資 {cr(f.invested)} ・ 純回収{' '}
                  {cr(f.received)} ・ 管理費 {cr(f.fees)} ・ 組合還元{' '}
                  {cr(f.distributed ?? 0)}
                </p>
                {!!f.orbitPaid && (
                  <p>
                    うち軌道持分の累計払込 {cr(f.orbitPaid)} ／ 分配・売却回収{' '}
                    {cr(f.orbitReceived ?? 0)}
                  </p>
                )}
                <p>
                  {f.branches
                    .map(
                      (r) =>
                        world.bases[r.base]?.name +
                        ' ' +
                        r.name +
                        ' ' +
                        plotsText(world.bases[r.base]?.plots?.[r.name]?.lots.find(
                          (v) => v.owner === f.id,
                        )?.units ?? 0),
                    )
                    .join(' ／ ')}
                </p>
                {(world.companyPriority || !!f.awards) && (
                  <p>
                    優先輸送契約　獲得 {f.awards ?? 0} ／ 履行{' '}
                    {f.fulfilled ?? 0} ／ 未達・解除 {f.breaches ?? 0}
                  </p>
                )}
                {Object.values(world.priority ?? {})
                  .filter((c) => c.company === f.id)
                  .map((c) => (
                    <p key={c.key}>
                      {world.bases[world.lines?.[c.key]?.to ?? '']?.name}向け　
                      {fineAmount(c.sent)} / 最低 {fineAmount(c.minimum)} ・{' '}
                      {date(c.until)}まで
                    </p>
                  ))}
                <ol>
                  {f.history.map((a, i) => (
                    <li key={i}>
                      {date(a.day)} {a.text}
                    </li>
                  ))}
                </ol>
              </>
            )}
          </div>
        )
      })}
    </section>
  )
}
