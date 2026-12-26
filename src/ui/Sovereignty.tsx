import { creditAmount } from './credits'
import { useState } from 'react'
import { Crown, ArrowUpRight } from 'lucide-react'
import type { World, Faction } from '../sim/types'
import type { Request } from '../worker/types'
import { dependency } from '../sim/sovereignty'
import { Combo } from './Combo'
import { date, FlagName } from './common'
import './sovereignty.css'

type Props = {
  w: World
  f: Faction
  goNation: (id: string) => void
  send?: (r: Request) => void
}
type Action = 'vassalize' | 'liberate' | 'merge'
const verbs = {
  vassalize: '属国化を要求',
  liberate: '属国を解放',
  merge: '属国を合併',
}
export function Sovereignty({ w, f, goNation, send }: Props) {
  const [chosen, choose] = useState('')
  const [pending, confirm] = useState<{ action: Action; target: string }>()
  function link(n: Faction) {
    return (
      <button key={n.id} className="ctLink" onClick={() => goNation(n.id)}>
        <FlagName f={n} />
        <ArrowUpRight />
      </button>
    )
  }
  const all = Object.values(w.factions)
  const subjects = all.filter((n) => n.overlordId === f.id && !n.mergedInto)
  const annexed = all.filter((n) => n.mergedInto === f.id)
  const master = w.factions[f.overlordId ?? '']
  const successor = w.factions[f.mergedInto ?? '']
  if (successor)
    return (
      <section className="ctBox sovereignty">
        <h3>
          {f.extinct ? '消滅' : '合併済み'}{' '}
          <time>{f.mergedAt != null && date(f.mergedAt)}</time>
        </h3>
        <div>
          {f.extinct ? '継承国' : '合併先'}　{link(successor)}
        </div>
        <p>
          この国の統治は終了しました。以前の出来事は「歴史」で確認できます。
        </p>
      </section>
    )
  const active = new Set(
    Object.values(w.bases)
      .filter((b) => b.status !== 'abandoned')
      .map((b) => b.ownerId),
  )
  const others = all.filter(
    (n) => n.id !== f.id && !n.mergedInto && active.has(n.id) && !n.overlordId,
  )
  const options = [...subjects, ...others]
  const target = options.find((n) => n.id === chosen) ?? options[0]
  const subject = master ? f : target
  const lord = master ?? f
  const d = subject && dependency(w, subject.id, lord.id)
  const isSubject = subject?.overlordId === lord.id
  const action =
    pending?.target === subject?.id &&
    (pending?.action === 'vassalize') !== isSubject
      ? pending?.action
      : undefined
  const blocked = (a: Action) =>
    a === 'merge'
      ? d?.mergeReason
      : a === 'vassalize' && !d?.canRequest
        ? d?.reason
        : ''
  // Say who acts on whom: the reader may only be looking at this country.
  const sentence = (a: Action) =>
    lord.name + 'から' + subject.name + 'へ「' + verbs[a] + '」…'
  function control(a: Action) {
    return (
      <button
        className="an-action"
        disabled={!send || !!blocked(a)}
        onClick={() => confirm({ action: a, target: subject.id })}
      >
        {sentence(a)}
      </button>
    )
  }
  return (
    <section className="ctBox sovereignty">
      <h3>
        <span>
          <Crown /> 主権と属国
        </span>
        <span>{master ? '属国' : subjects.length ? '宗主国' : '独立国'}</span>
      </h3>
      {!!annexed.length && (
        <div className="svRow">合併・継承した国 {annexed.map(link)}</div>
      )}
      {master && (
        <div className="svRow">
          宗主国 {link(master)}{' '}
          {f.subjectSince != null && <time>{date(f.subjectSince)} から</time>}
        </div>
      )}
      {!!subjects.length && (
        <div className="svRow">
          属国 {subjects.length}か国 {subjects.map(link)}
        </div>
      )}
      {!master && active.has(f.id) && target && (
        <div className="svRow">
          交渉相手{' '}
          <Combo
            aria-label="属国・交渉相手"
            value={target.id}
            onChange={(e) => {
              choose(e.target.value)
              confirm(undefined)
            }}
          >
            {options.map((n) => (
              <option key={n.id} value={n.id}>
                {n.name}
                {n.overlordId ? '（属国）' : ''}
              </option>
            ))}
          </Combo>
        </div>
      )}
      {isSubject && subject.budget && (
        <div className="svFunding">
          <strong>
            {subject.name}と{lord.name}の資金移動（最新決算・年換算 Cr）
          </strong>
          <div>
            上納金 → {lord.name}
            <b>
              {creditAmount((subject.budget.tribute ?? 0) * (w.usdPerCr ?? 1))}
            </b>
          </div>
          <div>
            交付金 → {subject.name}
            <b>
              {creditAmount(
                (subject.budget.grantIncome ?? 0) * (w.usdPerCr ?? 1),
              )}
            </b>
          </div>
          <div>
            インフラ投資 → {subject.name}
            <b>
              {creditAmount(
                (subject.budget.investmentIncome ?? 0) * (w.usdPerCr ?? 1),
              )}
            </b>
          </div>
          <p>
            交付金は一般財源です。インフラ投資は現地の工事と修繕に使います。
          </p>
        </div>
      )}
      {d && active.has(f.id) && (
        <>
          <div className="svScores">
            {(
              [
                ['経済依存度', d.economic, '%'],
                ['貿易相手シェア', d.share, '%'],
                ['取引額 / GDP', d.exposure, '%'],
                ['友好度', d.trust, ''],
                ['価値観の一致', d.affinity, '%'],
                ['受諾評価', d.acceptance, '点'],
              ] as const
            ).map(([label, value, unit]) => (
              <div key={label}>
                <span>{label}</span>
                <b>{Number.isFinite(value) ? value.toFixed(1) + unit : '―'}</b>
              </div>
            ))}
          </div>
          <p>
            {subject.name}の直近約1年間の対外取引に占める{lord.name}
            の割合を、取引額がGDPの5%未満ならその規模に応じて割り引いています。
          </p>
          {isSubject ? (
            <p>
              {!master &&
                subject.subjectSince != null &&
                date(subject.subjectSince) + ' に属国化。'}{' '}
              従属中は通常、両国間の関税が免除され、属国からの宣戦布告はできません。合併には平時・従属10年以上・友好度65以上・価値観の一致55%以上が必要です。
            </p>
          ) : (
            <p>
              平時に経済依存度40%以上で要求でき、受諾評価60点以上で成立します。友好度や価値観の一致で受諾評価は上がり、自治志向が強いと下がります。戦争で属国を持たない独立国の首都を攻略すると、講和時に属国化できます。
            </p>
          )}
          <div className="svOrders">
            <div>
              <strong>介入</strong>
              <span>
                あなたが{lord.name}
                に行動を促します。次の画面で確認するまで実行しません。
              </span>
            </div>
            <span className="svReason">
              {isSubject
                ? d.mergeReason || '合併可能'
                : d.canRequest && d.acceptance < 60
                  ? '要求可能 ・ 受諾評価が低いため拒否の見込み'
                  : d.reason || '属国化を要求できます'}
            </span>
            {!master &&
              !action &&
              (isSubject ? (
                <>
                  {control('merge')}
                  {control('liberate')}
                </>
              ) : (
                control('vassalize')
              ))}
          </div>
          {action && !master && (
            <div className="svConfirm">
              <p>
                {lord.name}が{subject.name}に対して「{verbs[action]}
                」を実行します。
                {action === 'merge'
                  ? '拠点や保有船は宗主国に移り、独立した国家としての統治は終了します。'
                  : ''}
                年表に介入として記録されます。
              </p>
              <div className="svRow">
                <button
                  className="an-action"
                  onClick={() => confirm(undefined)}
                >
                  キャンセル
                </button>
                <button
                  className="an-action"
                  disabled={!send || !!blocked(action)}
                  onClick={() => {
                    send?.({
                      type: 'command',
                      command: {
                        kind: action,
                        target: subject.id,
                        other: lord.id,
                      },
                    })
                    send?.({ type: 'analysis' })
                    confirm(undefined)
                  }}
                >
                  介入を実行
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  )
}
