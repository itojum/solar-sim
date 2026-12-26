import type { ReactNode } from 'react'

// Method and caveats stay one press away, after the figures they explain.
export function Note({
  title = '計算方法と注意',
  children,
}: {
  title?: string
  children: ReactNode
}) {
  return (
    <details className="an-note noteBox">
      <summary>{title}</summary>
      <div>{children}</div>
    </details>
  )
}
