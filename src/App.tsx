import { appendSnapshot, currentRegion, cursor } from './worker/live'
import { isDetail, start, visit, switchView, type Place } from './ui/navigation'
import { initialPolicy } from './ui/policy'
import { useState, useEffect, useRef, lazy, Suspense } from 'react'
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
  ChevronsRight,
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
  name: engineName === 'zig' || engineName === 'zig-live' || engineName === 'ts-monthly' || engineName === 'ts-soa'
    ? engineName : 'ts',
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
    [filter, filterBy] = useState(0),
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
      if (r.type === 'clock') return setRenderDay(r.renderDay)
      if (r.type === 'frame') {
        setRenderDay(r.renderDay)
        const w = {
          ...r.world,
          ships: receivePaths(r.world.ships, r.paths, r.reset),
        }
        liveDay.current = w.day
        if (r.reset) {
          selectedOnMap.current = null
          navigate(start)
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
      if (e.isComposing || e.defaultPrevented) return
      if (e.key === 'Escape') {
        if (e.repeat || document.querySelector('.pickList')) return
        if (dialog) close()
        else if (menu) toggle(false)
        else {
          selectedOnMap.current = null
          setMode('system')
          setFocused(false)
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
  if (!world)
    return <div className="loading">{notice || '太陽系を構築中…'}</div>
  const w = world,
    base =
      w.bases[baseId]?.bodyId === body
        ? w.bases[baseId]
        : Object.values(w.bases).find((b) => b.bodyId === body)
  function openBase(id: string) {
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
    else choose(e.bodyId ?? 'earth', true)
  }
  const controls = { w, body, base, shipId, mode, choose, focus, focused }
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
            title={'速度' + i + '（' + i + 'キー）: ' + pace(i)}
          >
            {i}
            <small>{paces[i]}</small>
          </button>
        ))}
      </div>
      <span className="status" data-running={!!speed} role="status">
        {speed ? (
          <>
            <ChevronsRight size={17} />
            進行中
          </>
        ) : (
          <>
            <Pause size={13} fill="currentColor" />
            停止中
          </>
        )}
      </span>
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
          <button title="保存・読込" onClick={() => open('archive')}>
            <Save />
            <span>保存</span>
          </button>
          <button title="設定" onClick={() => open('settings')}>
            <Settings />
            <span>設定</span>
          </button>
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
            layers={layers}
            toggle={() => toggle(!menu)}
          />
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
        <Detail
          renderDay={renderDay}
          {...controls}
          choose={(id, open) => choose(id, open && (!focused || id === body))}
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
          showAccounts={() =>
            open('analysis', { section: '天体統計', page: '経済', body })
          }
          showBaseStats={(base) =>
            open('analysis', { section: '拠点別統計', body, base })
          }
          showStats={() =>
            open('analysis', { section: '天体統計', body, page: '人口' })
          }
          showBodyOverview={() =>
            open('analysis', { section: '天体統計', body })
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
          intervene={() => open('intervention')}
        />
        <section className="log">
          <div className="logBar">
            <button className="logTitle" onClick={() => collapse(!collapsed)}>
              <History />
              年表
              <ChevronDown
                style={{ transform: collapsed ? 'rotate(180deg)' : '' }}
              />
            </button>
            <div className="logFilters">
              {['すべて', '重要', '介入', '危機'].map((k, i) => (
                <button
                  key={k}
                  className={filter === i ? 'active' : ''}
                  onClick={() => {
                    filterBy(i)
                    collapse(false)
                  }}
                >
                  {k}
                </button>
              ))}
            </div>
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
                entries={w.chronicle}
                jump={jump}
                kind={['', 'important', 'intervention', 'crisis'][filter]}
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
                  <small
                    className="dashboardStamp"
                    title="表示データは自動更新されます"
                  >
                    {snap ? '表示 ' + date(snap.world.day) : '読込中'}
                  </small>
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
              <Options policy={policy} update={setPolicy} />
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
                  filterBy(0)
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
