import { it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { Detail } from './Detail'
import { Scene, type Mode } from './Scene'
import { createWorld } from '../sim'

const noop = () => {}
it('offers focus in each detail banner and displays the tracked planet in the scene', () => {
  const w = createWorld(2026)
  const props = { w, body: 'saturn', shipId: '', choose: noop, focus: noop }
  for (const mode of ['planet', 'system', 'base', 'fleet'] as Mode[]) {
    const detail = renderToStaticMarkup(
      <Detail
        {...props}
        mode={mode}
        openBase={noop}
        openShip={noop}
        inspectShip={noop}
        clearShip={noop}
        tab={0}
        setTab={noop}
        fid=""
        setFid={noop}
      />,
    )
    expect(detail).not.toMatch(/介入する|環境と技術|SATURN|天体の詳細を開く/)
    expect(detail).toContain('天体にフォーカス')
    expect(detail).toContain('aria-keyshortcuts="F"')
  }
  const scene = renderToStaticMarkup(
    <Scene
      {...props}
      mode="system"
      paused
      focused
      setMode={noop}
      layers={{
        labels: false,
        belt: false,
        owners: false,
        orbits: true,
        ships: false,
      }}
      toggle={noop}
    />,
  )
  expect(scene).toContain('土星を追尾中')
  expect(scene).toContain('フォーカスを解除（Esc）')
})
