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
import type {
  Policy,
  Request,
  Save as FileWorld,
  SlotHead,
} from '../worker/types'
import { date, names, events } from './common'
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
  discovery: '指定した資源の備蓄が満杯になり、関連施設が発展します。',
  accident: '施設が損傷し、備蓄が減って住民の不満が高まります。',
  plague: '人口が18%減少し、不満が高まります。',
  migration:
    '空き住居の範囲で最大15%の人口が流入。放棄された拠点では復旧を開始します。',
  insight:
    '指定した分野で次世代の設計を発見します。実証・導入には人材と設備が必要です。習得済みなら重点研究を促進します。',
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
  const kind = actions[section][index][0],
    target =
      section === 0
        ? b
        : section === 2
          ? undefined
          : kind === 'death'
            ? person || w.activePeople[0]
            : f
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
          {actions[section].map(([, v], i) => (
            <button
              key={v}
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
            <Combo value={f} onChange={(e) => setF(e.target.value)}>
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
        <p>{effects[kind]}</p>
        {section === 1 && (
          <p>
            属国化の要求・合併・解放は、「詳細」→「国」→「外交」の「主権と属国」から行えます。
          </p>
        )}
        <button
          className="primary"
          disabled={kind === 'death' && !target}
          onClick={() =>
            apply({ kind, target, other: partner, tech, role, resource })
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
  policy,
  update,
}: {
  policy: Policy
  update: (p: Policy) => void
}) {
  return (
    <div className="form">
      <h3>事件発生時の速度</h3>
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
      <h3>操作方法</h3>
      <p>
        スペースで停止・再開、数字キー 1〜5 で速度を変更します。速度は順に毎秒
        1時間、7日、30日、180日、最高速です。経済と人口は1日ごとに更新します。
      </p>
      <p>
        Fキーで選択天体を追尾し、Escで天体・船の選択と追尾を解除します。天体をクリックで選択、ダブルクリックで接近します。太陽系ではドラッグで移動、右ドラッグまたはShift＋ドラッグで回転、ホイールで拡大・縮小できます。W/Sで上下移動、A/Dで左右移動、Q/Eで回転、＋/−キーやピンチで拡大・縮小できます。上面は黄道北極からの眺めです。圧縮表示は軌道間の余白を短縮します。実縮尺では直径と距離を同じ縮尺で投影します。点とラベル内の画像は目印です。圧縮時のみ天体の大きさを強調します。「艦隊」で船を選ぶと進行速度を維持して位置を示します。太い線は通過済み、細く淡い線は残りの航路です。
      </p>
      <p>
        天候は地域別の簡易モデルです。拠点の生産と損傷、惑星の雲と夜景に反映されます。年表の出来事を選ぶと現地を観察できます。
      </p>
      <h3>拠点の生活維持と貿易</h3>
      <p>
        「詳細」で「拠点」を選ぶと、住宅の実効定員と食料・水・電力の自給率を確認できます。天体環境と技術、利用できる地域の広さが開発の限界を決めます。住宅や生産の上限はゲーム内の推定値です。
      </p>
      <p>
        「貿易」の年換算額は直近30日間の取引から計算します。輸送間隔が長い場合は、累計件数と最終取引日も確認してください。
      </p>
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
        <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank">
          CC BY 4.0
        </a>
        ）
      </p>
    </div>
  )
}
export function Archive({
  w,
  slots,
  save,
  load,
}: {
  w: World
  // undefined は一覧の読み込み中、null は保存領域を開けない。
  slots: (SlotHead | undefined)[] | null | undefined
  save: (n: number) => void
  load: (source: Extract<Request, { type: 'start' | 'load' }>) => void
}) {
  const [seed, setSeed] = useState(
      String(crypto.getRandomValues(new Uint32Array(1))[0]),
    ),
    [randomNations, setRandomNations] = useState(false),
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
        {w.randomNations && '　ランダム国家'}
      </p>
      {slots === null && (
        <em>保存領域を開けません。ブラウザの設定を確認してください。</em>
      )}
      {slots?.some((file) => file && !file.readable) && (
        <p>
          旧版の保存は、施設の構成が今の版と違うため読み込めません。保存すると上書きされます。
        </p>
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
                  (file.readable ? '' : '（旧版）')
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
            disabled={!file?.readable}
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
      <h3>ファイルから読み込む</h3>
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
      <div className="rule" />
      <h3>新しい世界</h3>
      <div className="choices" role="group" aria-label="国家の生成方法">
        {['地域国家', 'ランダム国家'].map((label, i) => (
          <button
            key={label}
            className={randomNations === (i === 1) ? 'picked' : ''}
            aria-pressed={randomNations === (i === 1)}
            onClick={() => {
              setRandomNations(i === 1)
              confirm('')
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <p>
        {randomNations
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
          ask('new', () => load({ type: 'start', seed: +seed, randomNations }))
        }
      >
        <Plus />
        {check === 'new' ? '新しい世界に切り替える' : '2026年から始める'}
      </button>
    </div>
  )
}
