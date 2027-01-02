import { appendSnapshot, currentRegion, cursor } from './worker/live'
import { isDetail, start, visit, switchView, type Place } from './ui/navigation'
import { initialPolicy } from './ui/policy'
import { Outliner } from './ui/Outliner'
import {
  lenses,
  legend,
  includesEvent,
  observe,
  delta,
  type Lens,
} from './ui/lenses'
import { headcount } from './ui/credits'
import type { Overview } from './worker/overview'
import './ui/observer.css'
import { useMemo, useState, useEffect, useRef, lazy, Suspense } from 'react'
import {
  Play,
  Pause,
  ChartNoAxesCombined,
  LayoutDashboard,
  Settings2,
  Save,
  Settings,
  History,
  Maximize2,
  ChevronDown,
  X,
  Sparkles,
  CalendarDays,
  Check,
} from 'lucide-react'
import type { HistoryEvent, World } from './sim/types'
import type {
  Request,
  Response,
  Save as Snapshot,
  SlotHead,
} from './worker/types'
import type { Grid } from './orbit'
import type { Layers } from './render/system'
import { RecentChronicle } from './ui/Chronicle'
import { liveTail } from './worker/history'
import { pathReceiver } from './worker/flightPaths'
import { date } from './ui/common'
import { Scene, type Mode } from './ui/Scene'
import { Detail } from './ui/Detail'
import { Freeze } from './ui/Freeze'
import { Intervention, Settings as Options, Archive } from './ui/Dialogs'
import './ui/dashboard.css'
const Analysis = lazy(() => import('./ui/Analysis'))
const engineName = new URLSearchParams(location.search).get('engine')
const worker = new Worker(new URL('./worker/boot.ts', import.meta.url), {
  name:
    engineName === 'zig' || engineName === 'zig-live'
      ? engineName
      : 'ts-monthly',
  type: 'module',
})
const send = (r: Request) => worker.postMessage(r)
const rate = (speed: number) => send({ type: 'speed', speed })
const labels = {
  orbits: '公転軌道',
  labels: '全天体名を表示',
  ships: '艦船と航路',
  owners: '植民地の勢力色',
  belt: '小惑星帯',
}
// How much simulated time one real second covers.
const paces = ['', '1時間', '7日', '30日', '180日', '最高速']
const pace = (speed: number) =>
  speed === 5 ? '最高速' : '1秒で' + paces[speed]
const titles = {
  analysis: '統計',
  settings: '設定',
  archive: '保存・読込',
  intervention: '介入',
}
type Dialog = keyof typeof titles
function App() {
  const [lens, setLens] = useState<Lens>('政治')
  const [info, setInfo] = useState<Overview>()
  const [hidden, changeHidden] = useState<HistoryEvent['kind'][]>(() => {
    try {
      const value = JSON.parse(
        localStorage.getItem('solarHiddenEvents') ?? '[]',
      )
      return Array.isArray(value) ? value : []
    } catch {
      return []
    }
  })
  const [watch, setWatch] = useState(true)
  const [pins, setPins] = useState<string[]>([])
  const [world, setWorld] = useState<World>(),
    [renderDay, setRenderDay] = useState(0),
    [speed, setSpeed] = useState(0),
    [preset, setPreset] = useState(3),
    [policy, setPolicy] = useState(initialPolicy)
  const [dialog, show] = useState<Dialog>(),
    [navigation, navigate] = useState(start),
    [snap, setSnap] = useState<Snapshot>(),
    [grid, setGrid] = useState<Grid>(),
    // null は保存領域を開けないことを示す。
    [slots, setSlots] = useState<(SlotHead | undefined)[] | null>()
  const [mode, setMode] = useState<Mode>('system'),
    [body, setBody] = useState('earth'),
    [focused, setFocused] = useState(false),
    [baseId, setBase] = useState('b0'),
    [shipId, setShip] = useState(''),
    [fid, setFid] = useState(''),
    [tab, setTab] = useState(0)
  const [layers, setLayers] = useState<Layers>({
      orbits: true,
      labels: false,
      ships: true,
      belt: true,
      owners: true,
    }),
    [menu, toggle] = useState(false)
  const [collapsed, collapse] = useState(false),
    [filter, filterBy] = useState(1),
    [notice, notify] = useState('')
  const selectedOnMap = useRef<Partial<Place> | null>(null)
  const liveDay = useRef(0)
  const toastTimer = useRef(0),
    speedRef = useRef(0)
  function toast(t: string) {
    notify(t)
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => notify(''), 3600)
  }
  useEffect(() => {
    const receivePaths = pathReceiver()
    worker.onmessage = ({ data: r }: MessageEvent<Response>) => {
      if (r.type === 'export') {
        if (!r.file) {
          toast('書き出しに失敗しました')
          return
        }
        const link = document.createElement('a')
        link.href = URL.createObjectURL(r.file)
        link.download = 'solar-sim-' + date(r.day) + '.json'
        link.click()
        setTimeout(() => URL.revokeObjectURL(link.href), 30000)
        return
      }
      if (r.type === 'clock') return setRenderDay(r.renderDay)
      if (r.type === 'frame') {
        setRenderDay(r.renderDay)
        setInfo(r.overview)
        const w = {
          ...r.world,
          ships: receivePaths(r.world.ships, r.paths, r.reset),
        }
        liveDay.current = w.day
        if (r.reset) {
          selectedOnMap.current = null
          navigate(start)
          setPins([])
          setWatch(true)
        }
        setWorld((prev) => ({
          ...w,
          chronicle:
            !prev || r.reset
              ? w.chronicle
              : w.chronicle.length
                ? liveTail([...prev.chronicle, ...w.chronicle])
                : prev.chronicle,
        }))
        if (speedRef.current && r.speed === 0 && !r.reset && w.chronicle.length)
          toast(w.chronicle.at(-1)!.text)
        speedRef.current = r.speed
        setSpeed(r.speed)
        if (r.speed) setPreset(r.speed)
      } else if (r.type === 'saved') {
        if (!r.success) toast('保存に失敗しました')
        else if (r.slot) toast('スロット ' + r.slot + ' に保存しました')
      } else if (r.type === 'loaded')
        toast(r.success ? '世界を読み込みました' : '保存を読み込めませんでした')
      else if (r.type === 'slots') setSlots(r.heads ?? null)
      else if (r.type === 'grid') setGrid(r.grid)
      else if (r.type === 'applied')
        toast(
          r.success
            ? '介入を年表に記録しました'
            : '対象が変わったため介入できませんでした',
        )
      else setSnap((prev) => appendSnapshot(prev, r.save, r.keep))
    }
    worker.onerror = () => toast('計算エラーが発生しました')
    send({ type: 'start', seed: 2026 })
    rate(1)
    const timer = setInterval(() => {
      if (speedRef.current) send({ type: 'save', slot: 0 })
    }, 60000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => {
    send({ type: 'policy', policy })
    try {
      localStorage.setItem('solarPolicyV2', JSON.stringify(policy))
    } catch {}
  }, [policy])
  useEffect(() => {
    if (shipId && world && !world.ships[shipId]) {
      if (mode === 'fleet') setMode('system')
      setShip('')
      toast('艦隊の任務が終了しました')
    }
  }, [world, mode, shipId])
  function focus(active: boolean) {
    if (active && !body) return
    setFocused(active)
    if (active) {
      setMode('system')
      setShip('')
      if (shipId) setTab(0)
      toggle(false)
    }
  }
  function open(d: Dialog, target?: Partial<Place>) {
    show(d)
    toggle(false)
    if (d === 'archive') {
      setSlots(undefined)
      send({ type: 'slots' })
    }
    if (d === 'analysis') {
      selectedOnMap.current = null
      if (target) navigate((n) => visit(n, target))
      setSnap(undefined)
      setGrid(undefined)
      send({ type: 'analysis' })
    }
  }
  const regionDetail =
    navigation.current.page === '地域市場' && snap
      ? currentRegion(
          snap.world,
          navigation.current.nation,
          fid,
          navigation.current.body,
        )
      : undefined
  // Arm one request at a time. Switching regions also needs the new ledger.
  // A pause flushes the last partial interval, including event auto-pauses.
  useEffect(() => {
    if (dialog !== 'analysis' || !snap) return
    const from = cursor(snap)
    function refresh() {
      if (liveDay.current !== from.day || regionDetail !== from.regionDetail) {
        clearInterval(timer)
        send({ type: 'analysis', from, regionDetail })
      }
    }
    const timer = setInterval(refresh, speed === 5 ? 1000 : 650)
    if (!speed || regionDetail !== from.regionDetail) refresh()
    return () => clearInterval(timer)
  }, [dialog, snap, speed, regionDetail])
  function close() {
    show(undefined)
    setSnap(undefined)
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (
        e.isComposing ||
        e.defaultPrevented ||
        document.getElementById('actions')?.matches(':popover-open')
      )
        return
      if (e.key === 'Escape') {
        if (e.repeat || document.querySelector('.pickList')) return
        if (dialog) close()
        else if (menu) toggle(false)
        else {
          selectedOnMap.current = null
          setMode('system')
          setFocused(false)
          setWatch(true)
          setBody('')
          setBase('')
          setShip('')
          setFid('')
          setTab(0)
        }
        return
      }
      if (
        (dialog && dialog !== 'analysis') ||
        (e.target as HTMLElement).isContentEditable ||
        ['INPUT', 'SELECT', 'TEXTAREA'].includes(
          (e.target as HTMLElement).tagName,
        ) ||
        e.ctrlKey ||
        e.altKey ||
        e.metaKey
      )
        return
      if (!dialog && e.code === 'KeyF' && world) {
        e.preventDefault()
        if (!e.repeat) focus(!focused)
      } else if (e.code === 'Space') {
        e.preventDefault()
        if (!e.repeat) rate(speed ? 0 : preset)
      } else if (/^[1-5]$/.test(e.key)) rate(+e.key)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const data = useMemo(
    () => world && observe(world, info, lens),
    [world, info, lens],
  )
  const feed = useMemo(
    () =>
      world?.chronicle.filter(
        (e) =>
          !hidden.includes(e.kind) && (filter !== -1 || includesEvent(lens, e)),
      ) ?? [],
    [world?.chronicle, lens, hidden, filter],
  )
  if (!world || !data)
    return <div className="loading">{notice || '太陽系を構築中…'}</div>
  const w = world,
    base =
      w.bases[baseId]?.bodyId === body
        ? w.bases[baseId]
        : Object.values(w.bases).find((b) => b.bodyId === body)
  function openBase(id: string) {
    setWatch(false)
    if (!w.bases[id]) return
    selectedOnMap.current = {
      section: '拠点別統計',
      base: id,
      body: w.bases[id].bodyId,
    }
    setBody(w.bases[id].bodyId)
    setBase(id)
    setMode('base')
    setFocused(false)
    setFid('')
    setTab(1)
    setShip('')
    if (dialog) close()
  }
  function openShip(id: string) {
    setWatch(false)
    if (!w.ships[id]) {
      close()
      toast('艦隊の任務はすでに終了しました')
      return
    }
    selectedOnMap.current = { section: '航路', page: '艦隊' }
    setBody(w.ships[id].bodyId)
    setMode('system')
    setLayers((l) => ({ ...l, ships: true }))
    setShip(id)
    setFocused(false)
    setTab(3)
    setFid('')
    if (dialog) close()
  }
  function choose(id: string, zoom: boolean) {
    setWatch(false)
    if (w.ships[id]) {
      openShip(id)
      return
    }
    selectedOnMap.current = { section: '天体統計', body: id }
    setBody(id)
    setFid('')
    setBase('')
    setShip('')
    setTab(0)
    if (zoom || mode !== 'system') setFocused(false)
    setMode(zoom || mode !== 'system' ? 'planet' : 'system')
    toggle(false)
  }
  function jump(e: HistoryEvent) {
    if (dialog) close()
    const a = e.actors.find((id) => w.bases[id]),
      s = e.actors.find((id) => w.ships[id])
    if (s) openShip(s)
    else if (a) openBase(a)
    else {
      const nation = e.actors.find(
        (id) => w.factions[id] && !w.factions[id].mergedInto,
      )
      const capital = nation && w.bases[w.factions[nation].capitalId]
      choose(e.bodyId ?? (capital ? capital.bodyId : 'earth'), true)
      if (nation) {
        setTab(2)
        setFid(nation)
        selectedOnMap.current = { section: '国別統計', nation }
      }
    }
  }
  const controls = { w, body, base, shipId, mode, choose, focus, focused }
  function switchLens(l: Lens) {
    selectedOnMap.current = null
    setLens(l)
    setWatch(true)
    setMode('system')
    setFocused(false)
    setShip('')
    filterBy(-1)
    collapse(false)
    toggle(false)
  }
  const timeline = (
    <div className="timeline">
      <div className="date">
        <CalendarDays />
        {date(w.day)}
        {(speed === 1 || !speed) && (
          <time>
            {new Date(946728000000 + Math.round(renderDay * 86400000))
              .toISOString()
              .slice(11, 16)}
          </time>
        )}
      </div>
      <div
        className="speeds"
        role="group"
        aria-label="時間操作"
        data-running={!!speed}
      >
        <button
          className="play"
          aria-label={speed ? '一時停止' : '再生'}
          onClick={() => rate(speed ? 0 : preset)}
          title={speed ? '一時停止（スペース）' : '再生（スペース）'}
        >
          {speed ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
        </button>
        <small>1秒で</small>
        {[1, 2, 3, 4, 5].map((i) => (
          <button
            key={i}
            aria-pressed={speed === i}
            aria-label={'速度' + i + '、' + pace(i)}
            className={i === preset ? 'active' : ''}
            onClick={() => rate(i)}
            title={'速度' + i + '（' + i + 'キー）'}
          >
            {i}
            <small>{paces[i]}</small>
          </button>
        ))}
      </div>
      {!dialog && (
        <div className="worldPulse">
          <span title="太陽系の居住人口">{headcount(data.total)}</span>
          {data.growth != null && (
            <span title="実質GDP・12決算前比">GDP {delta(data.growth)}</span>
          )}
          {!!w.wars.length && <span>戦争 {w.wars.length}</span>}
          {!!data.alerts.length && (
            <button onClick={() => switchLens('危機')}>
              異常 {data.alerts.length}
            </button>
          )}
        </div>
      )}
    </div>
  )
  const detail = isDetail(navigation.current)
  // 詳細・統計は画面全体を覆う。背後の地図、情報欄、年表は更新しない。
  const covered = dialog === 'analysis'
  function dashboard(detail: boolean) {
    const selected = selectedOnMap.current
    navigate((n) => switchView(selected ? visit(n, selected) : n, detail))
    open('analysis')
  }
  return (
    <main className={collapsed ? 'collapsed' : ''}>
      <header>
        <div className="brand">
          <img src="/mark.svg" />
          太陽系文明史
        </div>
        {dialog !== 'analysis' && timeline}
        <nav>
          <button
            onClick={() => dashboard(true)}
            title="国・天体・拠点の現況と内訳、ランキング、航路、歴史"
          >
            <LayoutDashboard />
            詳細
          </button>
          <button
            onClick={() => dashboard(false)}
            title="人口・GDP・雇用・貿易・財政などの推移"
          >
            <ChartNoAxesCombined />
            統計
          </button>
          <button popoverTarget="actions" title="保存・設定・介入">
            <Settings />
            メニュー
          </button>
          <div
            id="actions"
            popover="auto"
            onClick={(e) => e.currentTarget.hidePopover()}
          >
            <button onClick={() => open('archive')}>
              <Save />
              保存・読込
            </button>
            <button onClick={() => open('settings')}>
              <Settings />
              設定
            </button>
            <button onClick={() => open('intervention')}>
              <Sparkles />
              介入する
            </button>
          </div>
        </nav>
      </header>
      <Freeze when={covered}>
        <div className="map">
          <Scene
            {...controls}
            renderDay={renderDay}
            paused={!speed || covered}
            setMode={(m) => {
              setMode(m)
              setWatch(m === 'system' && !shipId)
              if (m !== 'system') setFocused(false)
              toggle(false)
              if (m === 'planet' || m === 'base') setShip('')
              setTab(
                m === 'base'
                  ? 1
                  : m === 'fleet' || (m === 'system' && shipId)
                    ? 3
                    : 0,
              )
              setFid('')
            }}
            overlay={{ colors: data.colors, trade: lens === '貿易・航路' }}
            layers={layers}
            toggle={() => toggle(!menu)}
          />
          {mode === 'system' && (
            <>
              <nav aria-label="観察テーマ" className="lensDock">
                {lenses.map((l) => (
                  <button
                    key={l}
                    aria-pressed={lens === l}
                    onClick={() => switchLens(l)}
                  >
                    {l}
                  </button>
                ))}
              </nav>
              {legend[lens] && (
                <small className="mapLegend">{legend[lens]}</small>
              )}
            </>
          )}
          {menu && (
            <div className="menu glass layers">
              {(Object.keys(labels) as (keyof Layers)[]).map((k) => (
                <button
                  key={k}
                  onClick={() => setLayers({ ...layers, [k]: !layers[k] })}
                >
                  {labels[k]}
                  {layers[k] && <Check />}
                </button>
              ))}
            </div>
          )}
          {notice && <div className="notice glass">{notice}</div>}
        </div>
        {watch ? (
          <Outliner
            key={lens}
            w={w}
            data={data}
            lens={lens}
            pins={pins}
            body={body}
            pin={(id) =>
              setPins((p) =>
                p.includes(id) ? p.filter((x) => x !== id) : [...p, id],
              )
            }
            showBody={(id) => choose(id, false)}
            inspect={(r) => {
              if (r.type === 'ship') openShip(r.id)
              else if (r.type === 'body') choose(r.id, false)
              else if (r.type === 'base') openBase(r.id)
              else
                open('analysis', {
                  section: '国別統計',
                  nation: r.id,
                  page:
                    lens === '経済'
                      ? '経済'
                      : lens === '貿易・航路'
                        ? '貿易・関税'
                        : '基本情報',
                })
            }}
          />
        ) : (
          <div className="inspector">
            <button className="backWatch" onClick={() => switchLens(lens)}>
              ← {lens}の一覧
            </button>
            <Detail
              renderDay={renderDay}
              {...controls}
              choose={(id, open) =>
                choose(id, open && (!focused || id === body))
              }
              tab={tab}
              clearShip={() => {
                setShip('')
                setMode('system')
              }}
              inspectShip={() => setMode('fleet')}
              setTab={(t) => {
                setTab(t)
                if (t !== 3 && shipId) {
                  setShip('')
                  setMode('system')
                }
              }}
              fid={fid}
              setFid={(id) => {
                selectedOnMap.current = id
                  ? { section: '国別統計', nation: id }
                  : null
                setFid(id)
              }}
              openBase={openBase}
              openShip={openShip}
              showBaseStats={(base) =>
                open('analysis', { section: '拠点別統計', body, base })
              }
              showStats={() =>
                open('analysis', { section: '天体統計', body, page: '人口' })
              }
              showNationalOverview={(nation) =>
                open('analysis', { section: '国別統計', nation, body })
              }
              compare={(id) => {
                open('analysis', {
                  section: '天体統計',
                  body,
                  page: '衛星比較',
                  parent: id,
                })
              }}
            />
          </div>
        )}
        <section className="log">
          <div className="logBar">
            <button className="logTitle" onClick={() => collapse(!collapsed)}>
              <History />
              年表
              <ChevronDown
                style={{ transform: collapsed ? 'rotate(180deg)' : '' }}
              />
            </button>
            <button
              className="feedMode"
              onClick={() =>
                filterBy(filter === 1 ? -1 : filter === -1 ? 0 : 1)
              }
              title="重要・レンズ・すべてを順に切り替える"
            >
              {filter === 1 ? '重要' : filter === 0 ? 'すべて' : lens} ↻
            </button>
            <button
              title="年表を開く"
              onClick={() => open('analysis', { section: '歴史' })}
            >
              <Maximize2 />
              すべて見る
            </button>
          </div>
          {!collapsed && (
            <div className="events" key={filter}>
              <RecentChronicle
                entries={feed}
                jump={jump}
                kind={filter === 1 ? 'important' : ''}
              />
            </div>
          )}
        </section>
      </Freeze>
      {dialog && (
        <div
          className="backdrop"
          onPointerDown={(e) => {
            if (e.target === e.currentTarget) close()
          }}
        >
          <section
            className={'dialog ' + dialog}
            role="dialog"
            aria-label={
              dialog === 'analysis' && detail ? '詳細' : titles[dialog]
            }
          >
            <div className="dialogBar">
              {dialog === 'analysis' ? (
                <nav className="dashboardMode" aria-label="画面の切り替え">
                  <button
                    aria-pressed={detail}
                    onClick={() => navigate(switchView(navigation, true))}
                  >
                    <LayoutDashboard size={17} />
                    詳細
                  </button>
                  <button
                    aria-pressed={!detail}
                    onClick={() => navigate(switchView(navigation, false))}
                  >
                    <ChartNoAxesCombined size={17} />
                    統計
                  </button>
                </nav>
              ) : dialog === 'settings' ? (
                <Settings2 />
              ) : dialog === 'archive' ? (
                <Save />
              ) : (
                <Sparkles />
              )}
              {dialog !== 'analysis' && titles[dialog]}
              {dialog === 'analysis' ? (
                <>
                  {timeline}
                  {!snap && <small>読込中</small>}
                </>
              ) : (
                <small className="simulationState">
                  {speed ? '進行中　' + date(w.day) : '一時停止中'}
                </small>
              )}
              <button onClick={() => close()} title="閉じる">
                <X />
              </button>
            </div>
            {dialog === 'analysis' && (
              <Suspense fallback="読込中…">
                {!snap ? (
                  <div className="dashboardLoading">
                    記録を読み込んでいます…
                  </div>
                ) : (
                  <Analysis
                    nav={navigation}
                    navigate={navigate}
                    initialNation={fid}
                    inspectBody={(id) => {
                      close()
                      choose(id, true)
                    }}
                    save={snap}

                    send={send}
                    jump={jump}
                    grid={grid}
                    openBase={openBase}
                    openShip={openShip}
                  />
                )}
              </Suspense>
            )}
            {dialog === 'settings' && (
              <Options
                policy={policy}
                update={setPolicy}
                hidden={hidden}
                changeHidden={(items) => {
                  changeHidden(items)
                  try {
                    localStorage.setItem(
                      'solarHiddenEvents',
                      JSON.stringify(items),
                    )
                  } catch {}
                }}
              />
            )}
            {dialog === 'intervention' && (
              <Intervention
                w={w}
                initial={base?.id ?? ''}
                faction={fid}
                apply={(command) => {
                  send({ type: 'command', command })
                  close()
                  collapse(false)
                  filterBy(0)
                }}
              />
            )}
            {dialog === 'archive' && (
              <Archive
                w={w}
                slots={slots}
                download={() => {
                  send({ type: 'export' })
                  close()
                }}
                save={(slot) => {
                  send({ type: 'save', slot })
                  close()
                }}
                load={(source) => {
                  send(source)
                  // 枠の読込では、Workerが読み終えてから速度を引き継ぐ。
                  if (source.type === 'start') {
                    rate(speed)
                    toast(
                      source.save
                        ? '世界を読み込みました'
                        : '新しい世界を開始しました',
                    )
                  }
                  close()
                  setShip('')
                  setFocused(false)
                  choose('earth', false)
                  setMode('system')
                  filterBy(1)
                }}
              />
            )}
          </section>
        </div>
      )}
    </main>
  )
}
export default App
