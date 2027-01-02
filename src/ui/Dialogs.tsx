import { Combo } from './Combo'
import { useState } from 'react'
import {
  Sparkles,
  Save,
  Upload,
  Globe2,
  Users,
  Flag,
  Building2,
  Plus,
} from 'lucide-react'
import type { Command, World, Tech, Resource, EventKind } from '../sim/types'
import { roles, resources, resourceNames, techs, levelName } from '../sim/core'
import {
  saveVersion,
  type Policy,
  type Request,
  type Save as FileWorld,
  type SlotHead,
} from '../worker/types'
import { date, names, events, unitCredits } from './common'
import { readSave } from './storage'
const actions = [
  [
    ['discovery', '資源の発見'],
    ['accident', '施設事故'],
    ['plague', '疫病'],
    ['migration', '人口流入'],
  ],
  [
    ['insight', '技術のひらめき'],
    ['coup', '政変'],
    ['friendship', '友好'],
    ['hostility', '敵対'],
    ['suspendResearch', '研究費の停止'],
    ['restoreResearch', '停止解除'],
  ],
  [
    ['flare', '太陽フレア'],
    ['asteroid', '小惑星の接近'],
  ],
  [
    ['birth', '人物の登場'],
    ['death', '人物の退場'],
  ],
] as const
const effects: Record<Command['kind'], string> = {
  vassalize: '経済依存と友好関係から属国化を要求します。',
  merge: '条件を満たした属国を合併します。',
  liberate: '属国を解放します。',
  orderWarship:
    '戦力10の常備艦1隻を発注します。建造費と初月分を払い、船台と軍務人員を確保します。現在は母港での維持のみで、戦争には出撃しません。',
  discovery: '指定した資源の備蓄が満杯になり、関連施設が発展します。',
  accident: '施設が損傷し、備蓄が減って住民の不満が高まります。',
  plague: '人口が18%減少し、不満が高まります。',
  migration:
    '空き住居の範囲で最大15%の人口が流入。放棄された拠点では復旧を開始します。',
  insight:
    '指定した分野で次世代の設計を発見します。実証・導入には人材と設備が必要です。習得済みなら重点研究を促進します。',
  startCommonEducation:
    '複数の有力な文化が近い祖先を持ち、20年共存すると、各文化の年1%が共通の親文化へ移ります。',
  allowCommonEducation:
    '導入の判断を国に戻します。年度末に文化構成と教育の充足を確認します。',
  stopCommonEducation:
    '自律導入と親文化への移行を止め、共存年数の記録をリセットします。すでに移った住民の文化は変わりません。',
  suspendResearch:
    '研究費を20年間停止します。維持予算の不足が続くと、技術の一部を失います。',
  restoreResearch:
    '研究費の停止を解除します。次回決算から国家が予算を決め直します。失伝した技術の再習得には研究が必要です。',
  coup: '勢力の価値観が変化し、各拠点で不満が高まります。',
  friendship: '両勢力の関係が改善し、交易しやすくなります。',
  hostility: '両勢力の関係が悪化し、戦争の危険が高まります。',
  flare: '全拠点で蓄電設備が損傷し、エネルギー備蓄が激減します。',
  asteroid: '軌道変更作戦で全拠点の燃料が半減します。',
  birth: '選んだ役割の人物が登場し、所属勢力に影響を与えます。',
  death: '選んだ人物が引退し、所属勢力への効果がなくなります。',
}
export function Intervention({
  w,
  initial,
  faction,
  apply,
}: {
  w: World
  initial: string
  faction: string
  apply: (c: Command) => void
}) {
  const [section, setSection] = useState(initial ? (faction ? 1 : 0) : 2),
    [index, select] = useState(0)
  const [b, setB] = useState(initial || 'b0'),
    [f, setF] = useState(faction || w.bases[b]?.ownerId || 'f0'),
    [other, setOther] = useState(''),
    [role, setRole] = useState(roles[0]),
    [person, setPerson] = useState(''),
    [tech, setTech] = useState<Tech>('propulsion'),
    [resource, setResource] = useState<Resource>('water')
  const education = w.commonEducation?.[f]
  const optedOut = w.educationOptOut?.[f]
  const choices =
    section === 1 && w.scenario === 'countries'
      ? [
          ...actions[1],
          ['startCommonEducation', '共通教育を開始'] as const,
          optedOut
            ? (['allowCommonEducation', '国の判断に戻す'] as const)
            : ([
                'stopCommonEducation',
                education ? '共通教育を停止' : '自律導入を拒否',
              ] as const),
        ]
      : section === 0 && w.scenario === 'countries'
        ? [...actions[0], ['orderWarship', '常備艦を発注'] as const]
        : actions[section]
  const kind = (choices[index] ?? choices[0])[0],
    target =
      section === 0
        ? b
        : section === 2
          ? undefined
          : kind === 'death'
            ? person || w.activePeople[0]
            : f
  const owner = section === 0 ? w.factions[w.bases[b]?.ownerId] : undefined
  const fleet = owner?.fleet?.summary
  const counts = fleet?.counts
  const countries = Object.keys(w.factions).filter(
    (id) => !w.factions[id].mergedInto,
  )
  const partners = countries.filter((id) => id !== f),
    partner = partners.includes(other) ? other : partners[0]
  const opts = (ids: string[], name: (id: string) => string) =>
    ids.map((id) => (
      <option key={id} value={id}>
        {name(id)}
      </option>
    ))
  return (
    <>
      <div className="tabs">
        {['拠点', '勢力', '太陽系', '人物'].map((t, i) => {
          const Icon = [Building2, Flag, Globe2, Users][i]
          return (
            <button
              className={section === i ? 'active' : ''}
              key={t}
              onClick={() => {
                setSection(i)
                select(0)
              }}
            >
              <Icon />
              {t}
            </button>
          )
        })}
      </div>
      <div className="form">
        <div className="choices">
          {choices.map(([action, v], i) => (
            <button
              key={v}
              disabled={action === 'startCommonEducation' && !!education}
              className={index === i ? 'picked' : ''}
              onClick={() => select(i)}
            >
              {v}
            </button>
          ))}
        </div>
        {section === 0 && (
          <label>
            対象の拠点
            <Combo value={b} onChange={(e) => setB(e.target.value)}>
              {opts(
                Object.keys(w.bases),
                (k) => names[w.bases[k].bodyId] + ' ／ ' + w.bases[k].name,
              )}
            </Combo>
          </label>
        )}
        {(section === 1 || kind === 'birth') && (
          <label>
            対象の勢力
            <Combo
              value={f}
              onChange={(e) => {
                setF(e.target.value)
                if (index >= actions[1].length) select(0)
              }}
            >
              {opts(countries, (id) => w.factions[id].name)}
            </Combo>
          </label>
        )}
        {(kind === 'friendship' || kind === 'hostility') && (
          <label>
            相手勢力
            <Combo value={partner} onChange={(e) => setOther(e.target.value)}>
              {opts(partners, (id) => w.factions[id].name)}
            </Combo>
          </label>
        )}
        {kind === 'birth' && (
          <label>
            役割
            <Combo value={role} onChange={(e) => setRole(e.target.value)}>
              {opts(roles, (r) => r)}
            </Combo>
          </label>
        )}
        {kind === 'death' && (
          <label>
            人物
            <Combo value={target} onChange={(e) => setPerson(e.target.value)}>
              {opts(
                w.activePeople,
                (id) =>
                  w.people[id].name +
                  ' ／ ' +
                  w.people[id].role +
                  ' ／ ' +
                  w.factions[w.people[id].factionId].name,
              )}
            </Combo>
          </label>
        )}
        {kind === 'discovery' && (
          <label>
            資源
            <Combo
              value={resource}
              onChange={(e) => setResource(e.target.value as Resource)}
            >
              {resources.map((r) => (
                <option value={r} key={r}>
                  {resourceNames[r]}
                </option>
              ))}
            </Combo>
          </label>
        )}
        {kind === 'insight' && (
          <label>
            分野
            <Combo
              value={tech}
              onChange={(e) => setTech(e.target.value as Tech)}
            >
              {techs.map((r) => (
                <option value={r} key={r}>
                  {levelName(r, w.factions[f].tech[r])}
                </option>
              ))}
            </Combo>
          </label>
        )}
        {section === 1 && education && (
          <p>
            {education.automatic ? '国の判断で' : ''}共通教育を実施中。
            {education.parentName && education.candidate
              ? education.parentName +
                '文化への移行条件を満たした年数　' +
                education.candidate.years +
                ' / 20年'
              : '次の年度末に移行条件を確認します。'}
          </p>
        )}
        {section === 1 && optedOut && <p>共通教育の自律導入を停止中。</p>}
        {kind === 'orderWarship' && owner && (
          <p>
            {owner.name}の常備艦　現役 {counts?.現役 ?? 0}隻 ／ 稼働制限{' '}
            {counts?.稼働制限 ?? 0}隻 ／ 予備役 {counts?.予備役 ?? 0}隻 ／
            建造中 {counts?.建造中 ?? 0}隻
            <br />
            維持費の見込み（30日）　
            {unitCredits(fleet?.upkeep ?? 0, w.usdPerCr ?? 1)} Cr
            {!owner.budget && ' ／ 最初の国家決算を待っています'}
          </p>
        )}
        <p>{effects[kind]}</p>
        {section === 1 && (
          <p>
            属国化の要求・合併・解放は、「詳細」→「国」→「外交」の「主権と属国」から行えます。
          </p>
        )}
        <button
          className="primary"
          disabled={
            (kind === 'death' && !target) ||
            (kind === 'startCommonEducation' && !!education)
          }
          onClick={() =>
            apply(
              kind === 'orderWarship'
                ? { kind, target, other: owner?.id }
                : { kind, target, other: partner, tech, role, resource },
            )
          }
        >
          <Sparkles />
          介入を実行
        </button>
      </div>
    </>
  )
}
export function Settings({
  hidden,
  changeHidden,
  policy,
  update,
}: {
  hidden: EventKind[]
  changeHidden: (items: EventKind[]) => void
  policy: Policy
  update: (p: Policy) => void
}) {
  return (
    <div className="form">
      <h3>事件発生時の速度</h3>
      <div className="choices">
        {(['keep', 'slow', 'stop'] as const).map((mode, i) => (
          <button
            key={mode}
            onClick={() =>
              update(
                Object.fromEntries(
                  Object.keys(events)
                    .filter((k) => !['start', 'intervention'].includes(k))
                    .map((k) => [k, mode]),
                ),
              )
            }
          >
            {['すべてそのまま', 'すべて速度1', 'すべて停止'][i]}
          </button>
        ))}
      </div>
      <details>
        <summary>種類ごとに設定</summary>
        {(Object.keys(events) as EventKind[])
          .filter((k) => !['start', 'intervention'].includes(k))
          .map((k) => {
            const [name, Icon, c] = events[k]
            return (
              <label key={k}>
                <span className="flag">
                  <Icon color={c} />
                  {name}
                </span>
                <Combo
                  value={policy[k] ?? 'keep'}
                  onChange={(e) =>
                    update({
                      ...policy,
                      [k]: e.target.value as Policy[EventKind],
                    })
                  }
                >
                  <option value="stop">停止</option>
                  <option value="slow">速度1に落とす</option>
                  <option value="keep">そのまま</option>
                </Combo>
              </label>
            )
          })}
      </details>
      <details>
        <summary>地図の年表に表示する事件</summary>
        {(Object.keys(events) as EventKind[]).map((k) => (
          <label className="eventChoice" key={k}>
            {events[k][0]}
            <input
              type="checkbox"
              checked={!hidden.includes(k)}
              onChange={(e) =>
                changeHidden(
                  e.target.checked
                    ? hidden.filter((x) => x !== k)
                    : [...hidden, k],
                )
              }
            />
          </label>
        ))}
      </details>
      <details>
        <summary>出典と素材</summary>
        <p>
          軌道要素　
          <a
            href="https://ssd.jpl.nasa.gov/planets/approx_pos.html"
            target="_blank"
          >
            NASA JPL
          </a>
          （西暦3000年以降は外挿）
          <br />
          冥王星　
          <a
            href="https://science.nasa.gov/photojournal/pluto-color-map/"
            target="_blank"
          >
            NASA / JHUAPL / SwRI（PIA11707）
          </a>
          。南半球の黒い範囲は未観測域です。
          <br />
          宇宙背景　オリジナルのCSS（MIT）
          <br />
          天体テクスチャ（冥王星を除く）　
          <a href="https://www.solarsystemscope.com/textures/" target="_blank">
            Solar System Scope
          </a>
          （縮小・陰影加工、
          <a
            href="https://creativecommons.org/licenses/by/4.0/"
            target="_blank"
          >
            CC BY 4.0
          </a>
          ）
        </p>
      </details>
    </div>
  )
}
export function Archive({
  w,
  slots,
  download,
  save,
  load,
}: {
  w: World
  // undefined は一覧の読み込み中、null は保存領域を開けない。
  slots: (SlotHead | undefined)[] | null | undefined
  download?: () => void
  save: (n: number) => void
  load: (source: Extract<Request, { type: 'start' | 'load' }>) => void
}) {
  const [seed, setSeed] = useState(
      String(crypto.getRandomValues(new Uint32Array(1))[0]),
    ),
    [nationMode, setNationMode] = useState(0),
    [check, confirm] = useState(''),
    [picked, pick] = useState<{ name: string; save?: FileWorld }>()
  function ask(s: string, action: () => void) {
    if (check === s) action()
    else confirm(s)
  }
  return (
    <div className="form">
      <p>
        現在の世界　{date(w.day)}　シード {w.seed}
        {w.scenario === 'countries' && '　地球25か国'}
        {w.randomNations && '　ランダム国家'}
      </p>
      {slots === null && (
        <em>保存領域を開けません。ブラウザの設定を確認してください。</em>
      )}
      {slots?.some((file) => file && file.version !== saveVersion) && (
        <p>旧版の保存は今の版では読み込めません。保存すると上書きされます。</p>
      )}
      {slots?.map((file, i) => (
        <div className="slot" key={i}>
          <div>
            {i ? 'スロット ' + i : '自動保存'}
            <small>
              {file
                ? date(file.day) +
                  ' ／ ' +
                  file.seed +
                  (file.version === saveVersion ? '' : '（旧版）')
                : '空き'}
            </small>
          </div>
          {i > 0 && (
            <button
              className="outline"
              onClick={() => (file ? ask('s' + i, () => save(i)) : save(i))}
            >
              <Save />
              {check === 's' + i ? '上書き' : '保存'}
            </button>
          )}
          <button
            className="outline"
            disabled={file?.version !== saveVersion}
            onClick={() => ask('l' + i, () => load({ type: 'load', slot: i }))}
          >
            <Upload />
            {check === 'l' + i ? '切替確定' : '読込'}
          </button>
        </div>
      ))}
      <p>
        このブラウザに保存します。進行中は約1分ごとに自動保存します。世界を切り替えると未保存の進行は失われます。
      </p>
      <div className="rule" />
      <button className="outline" onClick={download}>
        現在の世界を書き出す
      </button>
      <details>
        <summary>ファイルから読み込む</summary>
        <label>
          セーブファイル（.json.gz、.json）
          <input
            type="file"
            accept=".gz,.json"
            onChange={(e) => {
              const file = e.target.files?.[0]
              pick(undefined)
              confirm('')
              if (file)
                readSave(file)
                  .then((save) => pick({ name: file.name, save }))
                  .catch(() => pick({ name: file.name }))
            }}
          />
        </label>
        {picked && !picked.save && (
          <em>{picked.name}は、この版で読み込めるセーブではありません。</em>
        )}
        {picked?.save && (
          <button
            className="outline"
            onClick={() =>
              ask('file', () =>
                load({
                  type: 'start',
                  seed: picked.save!.world.seed,
                  save: picked.save,
                }),
              )
            }
          >
            <Upload />
            {check === 'file'
              ? '切替確定'
              : date(picked.save.world.day) +
                ' ／ シード ' +
                picked.save.world.seed +
                ' を読込'}
          </button>
        )}
      </details>
      <details>
        <summary>新しい世界</summary>
        <div className="choices" role="group" aria-label="国家の生成方法">
          {['地域国家', 'ランダム国家', '地球25か国'].map((label, i) => (
            <button
              key={label}
              className={nationMode === i ? 'picked' : ''}
              aria-pressed={nationMode === i}
              onClick={() => {
                setNationMode(i)
                confirm('')
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <p>
          {nationMode === 2
            ? '実在の25か国と58都市で始めます。人口は約54.95億人。GDPは25か国の合計を基準に換算し、各国の生産と取引から計算します。'
            : nationMode === 1
              ? '架空の国名と初期技術の組み合わせをシードで決めます。都市と命名文化は各地域に残ります。'
              : '10地域の国家で始めます。実用化済みの技術と基礎研究の量は地域ごとに異なります。'}
        </p>
        <label>
          シード
          <input
            type="number"
            min="0"
            max="4294967295"
            value={seed}
            onChange={(e) => {
              setSeed(e.target.value)
              confirm('')
            }}
          />
        </label>
        <button
          className="primary"
          disabled={
            !seed ||
            Number(seed) < 0 ||
            !Number.isInteger(+seed) ||
            +seed > 4294967295
          }
          onClick={() =>
            ask('new', () =>
              load({
                type: 'start',
                seed: +seed,
                randomNations: nationMode === 1,
                ...(nationMode === 2 && { scenario: 'countries' as const }),
              }),
            )
          }
        >
          <Plus />
          {check === 'new' ? '新しい世界に切り替える' : '2026年から始める'}
        </button>
      </details>
    </div>
  )
}
