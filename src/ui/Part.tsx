import { createContext, useContext, type ReactNode } from 'react'

// The part of a page chosen in the switch above it. Outside the analysis
// screen there is no switch and every part is shown.
export const PartScope = createContext<string | undefined>(undefined)
export function Part({
  name,
  children,
}: {
  name: string | string[]
  children: ReactNode
}) {
  const chosen = useContext(PartScope)
  return chosen === undefined || [name].flat().includes(chosen) ? (
    <>{children}</>
  ) : null
}
// Lets a page move to another of its own parts, such as from the summary of a
// research project to its place in the technology tree.
export const OpenPart = createContext<((name: string) => void) | undefined>(
  undefined,
)
