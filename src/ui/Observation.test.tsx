import { expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { createWorld, intervene } from '../sim'
import { Biography, Priorities } from './Observation'
import { termFor } from './glossary'
it('shows the actual lifetime of an inventor and recent player actions', () => {
  const w = createWorld(2026)
  intervene(w, { kind: 'birth', target: 'f0', role: '発明家' })
  const id = w.activePeople.at(-1)!
  const html = () =>
    renderToStaticMarkup(<Biography p={w.people[id]} w={w} back={() => {}} />)
  expect(html()).toContain('0.12')
  expect(html()).toContain('登場')
  intervene(w, { kind: 'death', target: id })
  expect(html()).toContain('引退')
  expect(html()).toContain('在任時の影響（終了）')
})
it('limits the opening view to three risks and recognizes labels with units', () => {
  const f = createWorld(2026).factions.f0
  f.monitor = {
    day: 10000,
    rows: [],
    notified: {},
    issues: ['甲', '乙', '丙', '丁'].map((key) => ({
      key,
      title: key,
      score: 1,
      detail: key + 'の懸念',
    })),
  }
  const page = renderToStaticMarkup(<Priorities f={f} />)
  expect(page).toContain('丙の懸念')
  expect(page).not.toContain('丁の懸念')
  expect(termFor('消費者物価指数（CPI）')).toBe('消費者物価指数')
  expect(termFor('名目GDP（年換算）')).toBe('名目GDP')
  expect(termFor('企業補助金（30日）')).toBe('企業補助金')
})
