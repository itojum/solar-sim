import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Topic } from './navigation'
type Props = {
  tabs: Topic['tabs']
  page: string
  part?: string
  open: (page: string, part?: string) => void
  render: (page: string, part?: string) => ReactNode
}

// Keep section links in the existing navigation trail. Closed sections never
// mount their tables, filters or subscriptions.
export function Sections({ tabs, page, part, open, render }: Props) {
  const active = tabs.findIndex((t) => t.page === page && t.part === part)
  const [closed, close] = useState(-1)
  const root = useRef<HTMLDivElement>(null)
  const [extra, setExtra] = useState<number[]>([])
  const move = (i: number) => {
    const el = root.current?.children[i] as HTMLElement | undefined
    const panel = root.current?.closest('.analysisContent')
    if (el && panel)
      panel.scrollTop =
        i === 0
          ? 0
          : panel.scrollTop +
            el.getBoundingClientRect().top -
            panel.getBoundingClientRect().top -
            6
  }
  useLayoutEffect(() => move(active), [active])
  return (
    <>
      <nav className="contents" aria-label="目次">
        {tabs.map((t, i) => (
          <button
            key={i}
            aria-current={i === active ? 'location' : undefined}
            onClick={() => {
              close(-1)
              if (i === active) move(i)
              else open(t.page, t.part)
            }}
          >
            {t.name}
          </button>
        ))}
      </nav>
      <div ref={root}>
        {tabs.map((t, i) => {
          const visible = i === active ? closed !== i : extra.includes(i)
          return (
            <section className="reportSection" key={t.page + t.part}>
              <button
                className="sectionTitle"
                aria-expanded={visible}
                onClick={() => {
                  if (i === active) {
                    close(visible ? i : -1)
                    return
                  }
                  setExtra((prev) =>
                    visible ? prev.filter((x) => x !== i) : [...prev, i],
                  )
                }}
              >
                {visible ? '−' : '＋'}　{t.name}
              </button>
              {visible && render(t.page, t.part)}
            </section>
          )
        })}
      </div>
    </>
  )
}
