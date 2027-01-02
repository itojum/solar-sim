import { loadRatio, hulls } from '../sim/freighter'
import { Combo } from './Combo'
import { childrenOf } from '../data/moons'
import { thumbnail } from './Satellites'
import { useEffect, useRef, useState } from 'react'
import {
  Orbit,
  Rotate3D,
  Globe2,
  Building2,
  Layers3,
  Plus,
  Minus,
  LocateFixed,
  CloudSun,
  Ship,
  ChevronDown,
  MousePointer2,
  X,
} from 'lucide-react'
import type { World, Base } from '../sim/types'
import { mountSystem, type Layers } from '../render/system'
import type { mountClose, CloseState } from '../render/close'
import { names } from './common'
import type { Choices } from '../render/picking'
import type { View } from '../render/projection'
import './camera.css'
import './focus.css'
export type Mode = 'system' | 'planet' | 'base' | 'fleet'
type Props = {
  w: World
  renderDay?: number
  body: string
  base?: Base
  shipId: string
  mode: Mode
  focused?: boolean
  focus?: (active: boolean) => void
  paused: boolean
  choose: (id: string, open: boolean) => void
  setMode: (m: Mode) => void
  overlay?: import('../render/system').Overlay
  layers: Layers
  toggle: () => void
}
const level = (b: Base) =>
  Math.round(b.facilities.slice(0, 5).reduce((a, v) => a + v.level, 0) / 5)
export function Scene({
  w,
  renderDay = w.day,
  body,
  base,
  mode,
  focused = false,
  focus,
  paused,
  choose,
  setMode,
  shipId,
  layers,
  overlay,
  toggle,
}: Props) {
  const canvas = useRef<HTMLCanvasElement>(null),
    host = useRef<HTMLDivElement>(null)
  const sys = useRef<ReturnType<typeof mountSystem> | null>(null),
    close = useRef<ReturnType<typeof mountClose> | null>(null)
  const [picker, setPicker] = useState<Choices>()
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!picker) return
    const dismiss = (e: Event) => {
      if (!list.current?.contains(e.target as Node)) setPicker(undefined)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPicker(undefined)
    }
    document.addEventListener('pointerdown', dismiss, true)
    document.addEventListener('wheel', dismiss, true)
    window.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', dismiss, true)
      document.removeEventListener('wheel', dismiss, true)
      window.removeEventListener('keydown', escape)
    }
  }, [picker])
  const [loading, load] = useState(false)
  const [help, setHelp] = useState(false)
  const [rotateDrag, setRotateDrag] = useState(false)
  const [view, setView] = useState<View>('oblique'),
    [real, setReal] = useState(true)
  const ref = useRef(choose)
  ref.current = choose
  const ship = w.ships[shipId]
  const bases = Object.values(w.bases).filter((b) => b.bodyId === body)
  const regions = bases
    .filter((b) => b.kind !== 'station')
    .map((b) => ({
      weather: b.weather,
      population: b.population,
      damage: b.damage,
      color: w.factions[b.ownerId].color,
      level: level(b),
    }))
  const state: CloseState = {
    mode: mode === 'system' ? 'planet' : mode,
    body,
    paused,
    day: renderDay,
    regions,
    baseCount: bases.length,
    weather: base?.weather ?? {
      name: '真空',
      cloud: 0,
      temp: 0,
      lat: 0,
      lon: 0,
      precipitation: 0,
    },
    population: base?.population ?? 0,
    damage: base?.damage ?? 0,
    level:
      mode === 'fleet' && ship
        ? ship.freighter
          ? w.factions[ship.ownerId].tech.shipbuilding
          : w.factions[ship.ownerId].tech.weapons
        : base
          ? level(base)
          : 1,
    war: w.wars.some((a) =>
      mode === 'fleet'
        ? a.shipId === shipId
        : mode === 'planet'
          ? w.bases[a.targetId]?.bodyId === body
          : a.targetId === base?.id,
    ),
    color:
      w.factions[
        mode === 'fleet' && ship ? ship.ownerId : (base?.ownerId ?? '')
      ]?.color ?? '#6bdcff',
    cargoClass:
      mode === 'fleet' && ship?.freighter
        ? hulls.findIndex((h) => h.className === ship.freighter!.className)
        : undefined,
    cargoFill:
      mode === 'fleet' && ship?.freighter
        ? loadRatio(ship.freighter, ship.freighter)
        : undefined,
    kind: mode === 'fleet' ? (ship?.kind ?? 'cargo') : (base?.kind ?? ''),
  }
  const last = useRef(state)
  last.current = state
  useEffect(() => {
    let off = false
    if (mode === 'system') {
      load(false)
      sys.current = mountSystem(
        canvas.current!,
        w,
        body,
        layers,
        (id, open) => ref.current(id, open),
        setView,
        setPicker,
      )
      sys.current.distance(real)
      sys.current.orient(view)
      if (view === 'free') setView('oblique')
    } else {
      load(true)
      import('../render/close').then((m) => {
        if (off) return
        close.current = m.mountClose(host.current!, last.current)
        load(false)
      })
    }
    return () => {
      off = true
      sys.current?.dispose()
      sys.current = null
      close.current?.dispose()
      close.current = null
    }
  }, [mode])
  useEffect(() => {
    sys.current?.setRotationDrag(rotateDrag)
    sys.current?.update(w, body, layers, shipId, renderDay, paused, overlay)
    close.current?.update(state)
  })
  // Apply after the renderer receives the new selection and drops any
  // fleet tracking, including when entering from a close view.
  useEffect(() => {
    if (mode !== 'system') return
    if (focused) {
      setPicker(undefined)
      setReal(true)
      sys.current?.frame(true)
    } else sys.current?.releaseFocus()
  }, [focused, mode])
  return (
    <section className="scene">
      {mode === 'system' ? (
        <canvas
          ref={canvas}
          className={'space' + (rotateDrag ? ' rotating' : '')}
          aria-label="太陽系の軌道図"
          aria-describedby="camera-help"
        />
      ) : (
        <div className="closeView" ref={host} />
      )}
      {mode === 'system' && picker && (
        <div
          ref={list}
          className="menu glass pickList"
          role="group"
          aria-label="対象を選択"
          style={{
            left: 'clamp(8px,' + (picker.x + 12) + 'px,100% - 218px)',
            top:
              'clamp(8px,' +
              (picker.y - 20) +
              'px,100% - ' +
              Math.min(340, picker.ids.length * 39 + 68) +
              'px)',
          }}
        >
          <Combo
            key={picker.ids.join('|')}
            inline
            aria-label="重なった対象を検索"
            placeholder="対象を検索"
            onChange={(e) => {
              setPicker(undefined)
              choose(e.target.value, false)
            }}
            icon={(id) =>
              names[id] ? (
                <i
                  className="comboBody"
                  style={{ backgroundImage: thumbnail(id) }}
                />
              ) : (
                <Ship />
              )
            }
          >
            {picker.ids.map((id) => (
              <option key={id} value={id} disabled={!names[id] && !w.ships[id]}>
                {names[id] ?? w.ships[id]?.name ?? '任務終了'}
              </option>
            ))}
          </Combo>
        </div>
      )}
      {loading && <div className="loading">描画を準備中…</div>}
      <details className="cameraDock glass">
        <summary>視点・表示</summary>
        <div
          className="viewControls glass"
          onClick={(e) => {
            const dock = e.currentTarget.closest('details')
            if (dock) dock.open = false
          }}
        >
          <button
            className={mode === 'system' ? 'active' : ''}
            onClick={() => setMode('system')}
          >
            <Orbit />
            太陽系
          </button>
          <button
            disabled={!body}
            className={mode === 'planet' ? 'active' : ''}
            onClick={() => setMode('planet')}
          >
            <Globe2 />
            惑星
          </button>
          <button
            disabled={!base}
            className={mode === 'base' ? 'active' : ''}
            onClick={() => setMode('base')}
          >
            <Building2 />
            拠点
          </button>
          {ship && (
            <button
              onClick={() => setMode('fleet')}
              className={mode === 'fleet' ? 'active' : ''}
            >
              <Ship />
              艦隊
            </button>
          )}
        </div>
        {mode === 'system' ? (
          <>
            <div className="angles glass">
              {(['oblique', 'north', 'side'] as const).map((v, i) => (
                <button
                  key={v}
                  className={v === view ? 'active' : ''}
                  onClick={() => {
                    setRotateDrag(false)
                    sys.current?.orient(v)
                    setView(v)
                  }}
                  title={
                    [
                      '斜め上から観察',
                      '黄道北極から見る（右が春分点）',
                      '黄道面と平行に見る',
                    ][i]
                  }
                >
                  {['斜め', '上面', '側面'][i]}
                </button>
              ))}
              <button
                className={'freeLook' + (rotateDrag ? ' active' : '')}
                aria-pressed={rotateDrag}
                aria-describedby="camera-help"
                onPointerEnter={(e) => {
                  if (e.pointerType === 'mouse') setHelp(true)
                }}
                onPointerLeave={() => setHelp(false)}
                onFocus={(e) => {
                  if (e.currentTarget.matches(':focus-visible')) setHelp(true)
                }}
                onBlur={() => setHelp(false)}
                onClick={() => {
                  setHelp(false)
                  setRotateDrag(!rotateDrag)
                }}
              >
                <Rotate3D size={16} />
                回転
              </button>
              <div
                role="tooltip"
                id="camera-help"
                className="cameraHelp glass"
                hidden={!help}
              >
                <span>右ドラッグで自由に回転</span>
                <span>「回転」がオンの間は左ドラッグでも回転</span>
                <span>
                  <kbd>F</kbd>天体にフォーカス　<kbd>Esc</kbd>選択解除
                </span>
                <span>
                  <kbd>W</kbd>
                  <kbd>A</kbd>
                  <kbd>S</kbd>
                  <kbd>D</kbd>移動　<kbd>Q</kbd>
                  <kbd>E</kbd>回転
                </span>
                <span>
                  <kbd>+</kbd>
                  <kbd>−</kbd>ホイール・ピンチで拡大縮小
                </span>
              </div>
            </div>
            {real && !ship && (
              <div className="framing glass">
                <button
                  onClick={() => {
                    focus?.(false)
                    sys.current?.overview()
                  }}
                >
                  全体
                </button>
                <button
                  onClick={() => {
                    focus?.(false)
                    sys.current?.frame(false)
                  }}
                >
                  内惑星
                </button>
                <button
                  hidden={!body}
                  disabled={!body}
                  className="followBody"
                  aria-pressed={focused}
                  onClick={() =>
                    focus ? focus(!focused) : sys.current?.frame(true)
                  }
                  title={
                    focused
                      ? 'フォーカスを解除（Esc）'
                      : '選択天体を追いながら拡大（F）'
                  }
                >
                  {names[body]}
                  {focused ? (
                    <>
                      を追尾中
                      <X size={15} />
                    </>
                  ) : childrenOf(body).length ? (
                    '圏を拡大'
                  ) : (
                    'を拡大'
                  )}
                </button>
              </div>
            )}
            <button
              className={'distanceButton glass ' + (real ? 'active' : '')}
              onClick={() => {
                focus?.(false)
                sys.current?.distance(!real)
                setReal(!real)
              }}
              title="天体の直径と距離を同じ縮尺で表示。点とラベル内の画像は位置を示す記号です。クリックで実縮尺と圧縮を切替"
            >
              {real ? '実縮尺' : '圧縮表示'}
              <span className="switchTrack" />
            </button>
            {ship?.route && (
              <div className="lineKey glass">
                <i />
                通過済み
                <i />
                残り航路
              </div>
            )}
            <button className="layerButton glass" onClick={toggle}>
              <Layers3 />
              表示設定
              <ChevronDown size={15} />
            </button>
            <div className="zoom">
              <div className="glass">
                <button
                  title="拡大 (+)"
                  onClick={() => sys.current?.scaleBy(1.25)}
                >
                  <Plus />
                </button>
                <button
                  title="縮小 (−)"
                  onClick={() => sys.current?.scaleBy(0.8)}
                >
                  <Minus />
                </button>
              </div>
              <button
                title="視点をリセット"
                className="glass"
                onClick={() => {
                  setRotateDrag(false)
                  focus?.(false)
                  sys.current?.reset()
                }}
              >
                <LocateFixed />
              </button>
            </div>
          </>
        ) : null}
      </details>
      {mode !== 'system' && (
        <>
          <div className="viewInfo glass">
            <b>
              {mode === 'base'
                ? base?.name
                : mode === 'fleet'
                  ? ship?.name
                  : names[body]}
            </b>
            {mode === 'base' && base && (
              <>
                <CloudSun />
                {base.weather.name}　{base.weather.temp}°C　雲量{' '}
                {Math.round(base.weather.cloud * 100)}%
                {base.damage > 0.01 && (
                  <em>損傷 {Math.round(base.damage * 100)}%</em>
                )}
              </>
            )}
            {state.war && <em>交戦中</em>}
          </div>
          <div className="hint">
            <MousePointer2 size={15} />
            WASD 移動 ・ ドラッグで回転 ・ ピンチで拡大
          </div>
        </>
      )}
    </section>
  )
}
