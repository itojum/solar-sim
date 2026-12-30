// Each port has a different mix and insertion order of workplaces. Only
// own entries belong in its books. Preserve that order through JSON reloads
// without growing a new chain of object layouts for every combination.
export function namedLedger<T>(source?: Record<string, T>): Record<string, T> {
  const book: Record<string, T> = Object.create(null)
  if (source) Object.assign(book, source)
  return book
}
