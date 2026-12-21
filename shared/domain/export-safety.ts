const FORMULA_TRIGGER_RE = /^[=+\-@\t\r\n]/

/**
 * Neutralizes CSV/XLSX formula injection triggers (=, +, -, @, \t, \r) per ADR-007 & OWASP.
 */
export function neutralizeSpreadsheetFormula(value: unknown): string {
  if (value === null || value === undefined) return ''
  // XML readers normalize CR and CRLF to LF. Normalize both exports before the formula guard.
  const str = String(value).replace(/\0/g, '').replace(/\r\n?/g, '\n')
  if (!str) return ''
  if (FORMULA_TRIGGER_RE.test(str)) {
    return `'${str}`
  }
  return str
}

function escapeCsvCell(value: unknown): string {
  const safe = neutralizeSpreadsheetFormula(value)
  if (/[",;\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`
  }
  return safe
}

/**
 * Produces a UTF-8 BOM formula-safe CSV document compatible with Russian Excel & LibreOffice.
 */
export function serializeFormulaSafeCsv(
  headers: readonly string[],
  rows: Iterable<readonly unknown[]>
) {
  let csv = '\uFEFF' + headers.map(escapeCsvCell).join(',') + '\r\n'
  let rowCount = 0
  for (const row of rows) {
    csv += row.map(escapeCsvCell).join(',') + '\r\n'
    rowCount++
  }
  return { csv, rowCount }
}
