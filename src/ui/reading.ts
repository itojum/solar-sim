import { compactTable } from './tables'
import { definitions, termFor } from './glossary'
import './reading.css'
const labels =
  '.bizStaff>span,.bizIncome>div,.bizTotals>div,.living span,.watchPanel>strong,th,dt,.acctKPIs>div,.ctMetrics span,.acctLedger>span,.finHead>div,.pieLegend span,.finColumns span,.bondSummary>div,.dutyFactors>div,.dutySteps>div,.pair,aside small,.an h3,.an h4,.an label,.an td:first-child,.an strong,.an span:first-child,.an-tools>span,.an-tools>time,.settlementGrid span'
const candidates = labels + ',.an-scroll,table,.analysisContent p.an-note'
export function installReading(root: HTMLElement) {
  const tip = document.createElement('div')
  tip.className = 'termPopup'
  tip.id = 'term-definition'
  tip.setAttribute('role', 'tooltip')
  tip.hidden = true
  document.body.append(tip)
  let current: HTMLElement | undefined
  function hide() {
    if (current) current.removeAttribute('aria-describedby')
    current = undefined
    tip.hidden = true
  }
  function show(el: HTMLElement) {
    const note = el.classList.contains('readNote')
    const name = note ? '補足' : el.dataset.term
    if (!name || el === current) return
    hide()
    current = el
    const title = document.createElement('strong')
    title.textContent = name
    tip.replaceChildren(
      title,
      note ? (el.textContent ?? '') : definitions[name],
    )
    tip.hidden = false
    el.setAttribute('aria-describedby', tip.id)
    const r = el.getBoundingClientRect()
    const x = Math.min(
      innerWidth - tip.offsetWidth - 10,
      r.left + r.width / 2 - tip.offsetWidth / 2,
    )
    const y =
      r.bottom + 9 + tip.offsetHeight < innerHeight
        ? r.bottom + 9
        : r.top - 9 - tip.offsetHeight
    tip.style.left = Math.max(10, x) + 'px'
    tip.style.top = Math.max(10, y) + 'px'
  }
  function target(e: Event) {
    return e.target instanceof Element
      ? e.target.closest<HTMLElement>('[data-term],.readNote')
      : null
  }
  for (const evt of ['pointerover', 'focusin', 'click'])
    root.addEventListener(evt, (e) => {
      const el = target(e)
      if (el) show(el)
      else if (evt !== 'pointerover') hide()
    })
  root.addEventListener('pointerout', (e) => {
    if (
      current &&
      current !== document.activeElement &&
      !(e.relatedTarget instanceof Node && current.contains(e.relatedTarget))
    )
      hide()
  })
  root.addEventListener('focusout', hide)
  window.addEventListener(
    'keydown',
    (e) => {
      if (current && e.key === 'Escape') {
        hide()
        e.preventDefault()
      }
    },
    true,
  )
  window.addEventListener('resize', hide)
  window.addEventListener('scroll', hide, true)
  const scroll = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      const box = target.closest<HTMLElement>('.an-scroll')
      if (!box) continue
      const wide = box.scrollWidth > box.clientWidth + 2
      box.classList.toggle('wideTable', wide)
      if (wide) {
        box.tabIndex = 0
        box.setAttribute('aria-description', '左右にスクロールできます')
      } else {
        box.removeAttribute('tabindex')
        box.removeAttribute('aria-description')
      }
    }
  })
  function mark(el: HTMLElement) {
    if (
      el.matches('p.an-note') &&
      !el.closest('details') &&
      !el.querySelector('button,input,a,select') &&
      (el.textContent?.length ?? 0) > 56
    ) {
      el.classList.add('readNote')
      el.tabIndex = 0
      return
    }
    if (el.matches('table,.an-scroll')) {
      if (el instanceof HTMLTableElement) compactTable(el)
      scroll.observe(el)
      return
    }
    if (
      el.hasAttribute('data-trait') ||
      el.closest('button,a,input,select,.combo') ||
      el.parentElement?.closest('[data-term]') ||
      el.querySelector('button,input,select,a,[data-term]')
    )
      return
    let label = ''
    for (const node of el.childNodes)
      if (node.nodeType === 3) label += node.textContent
    const name = termFor(label.trim())
    if (el.dataset.term && el.dataset.term !== name) {
      if (el === current) hide()
      delete el.dataset.term
      el.removeAttribute('tabindex')
    }
    if (
      !name ||
      el.hasAttribute('aria-describedby') ||
      el.hasAttribute('title')
    )
      return
    el.dataset.term = name
    el.tabIndex = 0
  }
  function scan(el: Element) {
    if (el instanceof HTMLElement && el.matches(candidates)) mark(el)
    el.querySelectorAll<HTMLElement>(candidates).forEach(mark)
  }
  const observer = new MutationObserver((records) => {
    // A page can change beneath a resting pointer. The tip goes with the page.
    if (
      current &&
      current !== document.activeElement &&
      !current.matches(':hover')
    )
      hide()
    for (const change of records) {
      if (change.type === 'characterData') {
        const el = change.target.parentElement
        if (
          el &&
          (el.dataset?.term ||
            /[一-龠ァ-ヶΔA-Z]/.test(change.target.nodeValue ?? '')) &&
          el.matches(labels)
        )
          mark(el)
        continue
      }
      for (const n of change.removedNodes)
        if (n instanceof Element) {
          if (current && n.contains(current)) hide()
          if (n.matches('table,.an-scroll')) scroll.unobserve(n)
          n.querySelectorAll('table,.an-scroll').forEach((el) =>
            scroll.unobserve(el),
          )
        }
      for (const n of change.addedNodes) if (n instanceof Element) scan(n)
    }
  })
  observer.observe(root, {
    childList: true,
    subtree: true,
    characterData: true,
  })
  scan(root)
}
