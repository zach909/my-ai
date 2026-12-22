// Rows of cells as CSV text, for the "Download CSV" buttons. Cells that start like a spreadsheet formula are made
// inert (a leading '), so a page cannot plant a formula in your spreadsheet. Same rules as the server's toCsv.
export function toCsvText(rows) {
  const cell = (v) => {
    let t = v === null || v === undefined ? '' : String(v)
    if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`
    return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
  }
  return rows.map(r => (Array.isArray(r) ? r : [r]).map(cell).join(',')).join('\r\n') + '\r\n'
}
