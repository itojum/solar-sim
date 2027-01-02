// The reading layer also handles tables mounted after a section opens.
// Leave multi-row headings and merged cells intact.
export function compactTable(table: HTMLTableElement) {
  if (!table.closest('.detailContent') || table.caption) return
  const header = table.tHead?.rows[0]
  if (!header || table.tHead?.rows.length !== 1 || header.cells.length < 7)
    return
  const cells = Array.from(header.cells)
  const caption = table.createCaption()
  caption.className = 'tableTools'
  const options = document.createElement('details')
  const summary = document.createElement('summary')
  summary.textContent = '表示列'
  options.append(summary)
  const hidden = new Set<number>()
  const house =
    table.closest('.householdPanel') && cells[0].textContent === '区分'
  const full = new Set(house ? [0, 1, 2, 6, 7, 10] : [0, 1, 2, 3, 4, 5])
  const apply = () => {
    for (const row of table.rows) {
      if (row.cells.length !== cells.length) continue
      Array.from(row.cells).forEach((cell, i) =>
        cell.toggleAttribute('data-omitted', hidden.has(i)),
      )
    }
  }
  cells.forEach((c, i) => {
    const label = document.createElement('label'),
      box = document.createElement('input')
    box.type = 'checkbox'
    box.checked = full.has(i)
    box.disabled = i === 0
    if (!box.checked) hidden.add(i)
    box.onchange = () => {
      if (box.checked) hidden.delete(i)
      else hidden.add(i)
      apply()
    }
    label.append(box, c.textContent?.trim() || '列' + (i + 1))
    options.append(label)
  })
  const fold = document.createElement('button')
  fold.type = 'button'
  const toggle = (collapsed: boolean) => {
    table.toggleAttribute('data-folded', collapsed)
    fold.textContent = collapsed ? '表を開く' : '表を閉じる'
    fold.setAttribute('aria-expanded', String(!collapsed))
  }
  fold.onclick = () => toggle(!table.hasAttribute('data-folded'))
  toggle(!house)
  caption.append(fold, options)
  apply()
  // Page changes may replace the rows without replacing the table.
  new MutationObserver(apply).observe(table, { childList: true, subtree: true })
}
