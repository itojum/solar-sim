import { DriveTable } from './DriveTable'
import { useContext, useState } from 'react'
import {
  designStep,
  stepsPerTier,
  trainingThresholds,
  catalog,
  nodes,
  eras,
  tracks,
  paths,
  tree,
  successors,
  type Track,
  type Node,
} from '../data/technology'
import {
  nextNode,
  owned,
  studyCost,
  requirements,
  researchSpeed,
} from '../sim/technology'
import { methodAdoption, methodGroups } from '../sim/methods'
import { START_DAY, techNames, techs } from '../sim/core'
import type { World, Faction, Base } from '../sim/types'
import { date } from './common'
import { creditAmount, headcount, percentPoints } from './credits'
import { OpenPart, Part } from './Part'
import './research.css'

export function Term({ name, tip }: { name: string; tip: string }) {
  return (
    <span className="rsTerm" tabIndex={0}>
      {name}
      <span role="tooltip">{tip}</span>
    </span>
  )
}
const tags: Record<Node['field'], string> = {
  propulsion: '宇宙 輸送 船舶',
  shipbuilding: '宇宙 輸送 船舶',
  navigation: '宇宙 輸送 船舶',
  life: '宇宙 居住 水 食料 農業',
  medicine: '宇宙 居住 健康',
  terraform: '宇宙 居住 開拓',
  energy: '電力 発電 燃料 推進 低推力 貨物',
  automation: '教育 雇用 ロボット',
  mining: '資源 産業',
  weapons: '防衛 艦隊',
}
const index = (n: Node) => stepsPerTier * (n.tier - 2) + 1 + n.step
export function Research({
  w,
  f,
  bases,
}: {
  w: World
  f: Faction
  bases: Base[]
}) {
  const k = f.knowledge
  const active = f.project && nextNode(f, f.project)
  const [selected, select] = useState<string>()
  const [group, filter] = useState<Track>()
  const [query, search] = useState('')
  const openPart = useContext(OpenPart)
  // One era at a time; it follows the selected research until one is picked.
  const [picked, setEra] = useState<number>()
  if (!k) return <p>研究記録を読み込んでいます</p>
  const focus = (selected && catalog[selected]) || active || nodes[0]
  const track = group ?? focus.track
  const inspect = (n: Node) => {
    openPart?.('技術系統')
    setEra(undefined)
    select(n.id)
    filter(n.track)
    search('')
  }
  const known = (n: Node) => k.count[n.field] > index(n)
  const progress = (n: Node) =>
    known(n)
      ? 1
      : Math.min(1, n.id === active?.id ? f.research : (k.partial[n.id] ?? 0))
  const status = (n: Node) =>
    known(n)
      ? '習得済'
      : active?.id === n.id
        ? '重点研究'
        : n.parents.every((p) => known(catalog[p]))
          ? '研究可能'
          : '前提待ち'
  const price = (v?: number) =>
    v == null ? '—' : creditAmount(v * (w.usdPerCr ?? 1)) + ' Cr'
  const sum = (key: 'researchers' | 'power' | 'faculty') =>
    bases.reduce((a, b) => a + (b.academy?.[key] ?? 0), 0)
  const stage = tree[focus.field].levels[focus.tier - 1]
  const era = picked ?? focus.era - 1
  // Stays on the finished study until the next monthly review.
  const aid = k.aid?.node === active?.id ? k.aid : undefined
  const applicants = new Set<string>()
  const delays = new Map<string, number>()
  let operating = 0,
    total = 0
  for (const b of bases) {
    const a = methodAdoption(b, focus.field, focus.tier)
    for (const name in b.equipment) {
      if (!methodGroups(name).includes(focus.field) || b.status === 'abandoned')
        continue
      applicants.add(name)
      const x = b.equipment[name]
      if (
        x.levels[focus.field] < focus.tier &&
        x.reason &&
        x.reason !== '利用できる技術を導入済み' &&
        x.reason !== '設備更新完了'
      ) {
        delays.set(x.reason, (delays.get(x.reason) ?? 0) + 1)
      }
    }
    operating += a.operating
    total += a.total
  }
  const queryText = query.trim()
  const findNode = (n: Node) =>
    (
      techNames[n.field] +
      n.title +
      tree[n.field].levels[n.tier - 1] +
      n.track +
      eras[n.era - 1] +
      tags[n.field]
    ).includes(queryText)
  const finished = techs.every((t) => !nextNode(f, t))
  const req = requirements(focus.era)
  const workforce = Object.values(w.bases).reduce(
    (n, b) => n + (b.ownerId === f.id ? (b.academy?.force ?? 0) : 0),
    0,
  )
  const cost = active ? studyCost(k, active) : 0
  const leaders = Object.values(w.factions).filter(
    (a) =>
      !a.mergedInto &&
      a.knowledge &&
      a.knowledge.count[focus.field] > index(focus),
  )
  const link = (n: Node) => (
    <button key={n.id} onClick={() => inspect(n)} className="rsLink">
      {known(n) ? '✓ ' : ''}
      {n.title}
    </button>
  )
  return (
    <div className="rs">
      <Part name="研究状況">
        <div className="ctMetrics">
          <div>
            <span>研究開発費 / 年</span>
            <b>{price(f.budget?.research)}</b>
            <small>次期上限・年換算 {price(f.budget?.researchLimit)}</small>
          </div>
          <div>
            <span>研究者</span>
            <b>{headcount(sum('researchers'))}</b>
            <small>大学教員 {headcount(sum('faculty'))}</small>
          </div>
          <div>
            <span>
              <Term
                name="研究力 / 30日"
                tip="研究所の人員・稼働・発明家から算出。第4・第5時代は研究者・教員・研究費がすべて目安を上回ると、実験を並行して研究力と上限が上がります。教育による上限を超えた研究力は他国の支援の効果を高めます。"
              />
            </span>
            <b>
              {k.rate.toFixed(2)} / {k.capacity.toFixed(2)}
            </b>
            <small>稼働換算 {headcount(sum('power'))}</small>
          </div>
          <div>
            <span>習得した技術</span>
            <b>
              {techs.reduce((a, t) => a + k.count[t], 0)} / {nodes.length}
            </b>
            <small>発明家 {f.bonuses['発明家'] ?? 0} 人</small>
          </div>
        </div>
        {w.day === START_DAY && (
          <p className="an-note">
            開始時の技術　
            {techs
              .filter((t) => f.tech[t] > 1)
              .map((t) => tree[t].levels[f.tech[t] - 1])
              .join('・') || '基本設計のみ'}
            {techs.map((t) => {
              const studied = (k.count[t] - 1) % stepsPerTier
              return studied ? (
                <span key={t}>
                  　{techNames[t]}の前提研究 {studied} / {designStep}
                </span>
              ) : null
            })}
          </p>
        )}
        <section className="ctBox rsFocus">
          <div>
            <span>重点研究　{active && techNames[active.field]}</span>
            <h3>
              {active ? (
                <button onClick={() => inspect(active)}>
                  {active.title}　{Math.round(100 * progress(active))}%
                </button>
              ) : finished ? (
                '全分野の研究を完了'
              ) : (
                '次の研究課題を選定中'
              )}
            </h3>
            <progress
              max={1}
              value={active ? progress(active) : Number(finished)}
            />
            {(f.researchFreezeUntil ?? 0) > w.day && (
              <p>研究費を停止中　{date(f.researchFreezeUntil!)} まで</p>
            )}
            <p>
              {k.reason}　研究体制の充足補正{' '}
              {Math.round(100 * (k.support ?? 1))}%
            </p>
            <p>
              <Term
                name="知識の維持"
                tip="年換算の研究予算枠が維持目安を下回ると、不足率に応じて失伝リスクが蓄積。全額停止なら初回は約15年。回復すれば低下し、失伝後も既設設備は残ります。"
              />
              　年 {price(k.upkeep ?? 0)}　失伝リスク蓄積{' '}
              {Math.floor(((k.shortfall ?? 0) / 180) * 100)}%　累計{' '}
              {k.lost ?? 0} 件
            </p>
            {active && (
              <small>
                目標　{tree[active.field].levels[active.tier - 1]}　·　
                {k.rate > 0
                  ? '完了見込 ' +
                    date(
                      w.day +
                        Math.ceil(
                          ((1 - progress(active)) * cost) / researchSpeed(k),
                        ) *
                          30,
                    )
                  : '稼働研究者の確保または復旧待ち'}
              </small>
            )}
          </div>
          <div>
            <Term
              name="他国の支援"
              tip="重点研究の内容を先に習得した国と、宗属関係、技術者の移民、研究協定、通商のいずれかがあると、自国の研究が速まります。最も効果の大きい1か国だけが対象です。"
            />
            <div className="rsSpread">
              {aid ? (
                <>
                  <span>{aid.channel}</span>
                  {w.factions[aid.source]?.name}
                  <b>研究速度 ＋{Math.round(100 * aid.bonus)}%</b>
                </>
              ) : (
                <small>交流先に先行する国なし</small>
              )}
            </div>
          </div>
        </section>
      </Part>
      <Part name="技術系統">
        <nav>
          {tracks.map((g) => (
            <button
              key={g}
              aria-pressed={!queryText && track === g}
              onClick={() => {
                filter(g)
                setEra(undefined)
                search('')
                select(
                  (active?.track === g
                    ? active
                    : (nodes.find((n) => n.track === g && !known(n)) ??
                      nodes.find((n) => n.track === g))
                  )?.id,
                )
              }}
            >
              {g}　{nodes.filter((n) => n.track === g && known(n)).length} /{' '}
              {nodes.filter((n) => n.track === g).length}
            </button>
          ))}
          <button
            aria-pressed={queryText === '宇宙'}
            onClick={() => search(queryText === '宇宙' ? '' : '宇宙')}
          >
            宇宙関連
          </button>
          <input
            type="search"
            aria-label="技術を検索"
            placeholder="全分野から技術・系統を検索"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </nav>
        <div className="rsBody">
          <article className="ctBox">
            <div className="rsKey">
              <span>● 習得済</span>
              <span>◉ 研究中</span>
              <span>○ 研究可能</span>
              <span>· 前提待ち</span>
            </div>
            {!queryText && (
              <div className="an-switch rsEras">
                {eras.map((name, i) => (
                  <button
                    key={name}
                    aria-pressed={era === i}
                    onClick={() => setEra(i)}
                    title={name}
                  >
                    時代 {i + 1}
                  </button>
                ))}
              </div>
            )}
            {eras.map((name, i) => {
              if (!queryText && era !== i) return null
              const list = nodes.filter(
                (n) =>
                  n.era === i + 1 &&
                  (queryText ? findNode(n) : n.track === track),
              )
              if (!list.length) return null
              return (
                <section key={name}>
                  <h4>
                    時代 {i + 1}　{name}
                  </h4>
                  {techs.map((t) => {
                    const row = list.filter((n) => n.field === t)
                    return row.length ? (
                      <div className="rsRow" key={t}>
                        <small>{techNames[t]}</small>
                        {row.map((n) => (
                          <button
                            key={n.id}
                            data-phase={status(n)}
                            aria-pressed={focus.id === n.id}
                            onClick={() => select(n.id)}
                            title={status(n) + ' ・ ' + tree[n.field].effect}
                          >
                            {known(n)
                              ? '● '
                              : status(n) === '研究可能'
                                ? '○ '
                                : status(n) === '前提待ち'
                                  ? '· '
                                  : '◉ '}
                            {n.title}
                          </button>
                        ))}
                      </div>
                    ) : null
                  })}
                </section>
              )
            })}
            {queryText && !nodes.some(findNode) && (
              <p>一致する技術がありません</p>
            )}
          </article>
          <section className="ctBox rsInspector" aria-label="研究項目の詳細">
            <small>
              {focus.track}　/　{techNames[focus.field]}　/　時代 {focus.era}
            </small>
            <h3>{focus.title}</h3>
            <p>
              {status(focus)}　{percentPoints(progress(focus) * 100)}
            </p>
            <progress value={progress(focus)} max={1} />
            <p>
              {stage}　·　{tree[focus.field].effect}
            </p>
            {focus.step < designStep && (
              <small>
                設計の前提研究 {focus.step + 1} / {designStep}　·　{stage}
                の実用化に必要
              </small>
            )}
            {(focus.field === 'energy' || focus.field === 'propulsion') && (
              <DriveTable tech={f.tech} tier={focus.tier} />
            )}
            <h4>前提技術</h4>
            {focus.parents.length
              ? focus.parents.map((p) => link(catalog[p]))
              : '開始時の基礎技術'}
            <h4>次に解禁</h4>
            {successors[focus.id]?.map(link) ?? '最終段階'}
            <h4>この技術の研究経路</h4>
            <div className="rsPath">
              {paths[focus.field]
                .filter((n) => n.tier === focus.tier)
                .map(link)}
            </div>
            <p>
              {focus.era > 2 && (
                <>
                  最大効率の目安　研究者 {headcount(workforce * req.labs)} ·
                  教員 {headcount(workforce * req.faculty)} · 年{' '}
                  {price((workforce * req.spending * 365.2425) / 30)}
                  <br />
                </>
              )}
              必要研究力 {studyCost(k, focus).toFixed(1)}　·　習得{' '}
              {leaders.length} か国
            </p>
            <h4>国内の実用化</h4>
            {focus.field === 'automation' &&
              trainingThresholds.includes(index(focus) + 1) && (
                <p>大学の資格訓練枠 ＋12%</p>
              )}
            {k.proof[focus.field] != null &&
              owned(k, focus.field) === focus.tier && (
                <progress
                  max={focus.era + 2}
                  value={k.proof[focus.field]}
                  aria-label="標準化試験の進捗"
                />
              )}
            <p>
              {owned(k, focus.field) >= focus.tier
                ? f.tech[focus.field] >= focus.tier
                  ? '実用化済み'
                  : '標準化試験中'
                : '設計未取得'}
            </p>
            <Term
              name="設備導入率"
              tip="対象施設の能力のうち、この世代以上の方式で実際に稼働している割合。損傷や改修中の停止を含みます。"
            />
            　
            <b>{total ? percentPoints((100 * operating) / total) : '対象外'}</b>
            <p>
              {applicants.size > 0 && (
                <>対象　{Array.from(applicants).join('・')}</>
              )}
            </p>
            {delays.size > 0 && k.levels[focus.field] >= focus.tier && (
              <p>
                未導入施設の状況　
                {[...delays]
                  .sort((a, b) => b[1] - a[1])
                  .slice(0, 2)
                  .map(([r, n]) => r + '（' + n + '件）')
                  .join('、')}
              </p>
            )}
          </section>
        </div>
      </Part>
    </div>
  )
}
