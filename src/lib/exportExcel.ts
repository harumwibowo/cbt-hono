import * as XLSX from 'xlsx'

type Cell = string | number | null | undefined

/** Buat respons .xlsx (SheetJS) dengan lebar kolom otomatis. */
export function xlsxResponse(filename: string, rows: Cell[][], sheetName = 'Hasil'): Response {
  const sheet = XLSX.utils.aoa_to_sheet(
    rows.map((row) => row.map((cell) => (cell === null || cell === undefined ? '' : cell))),
  )

  const columnCount = rows.reduce((max, row) => Math.max(max, row.length), 0)
  sheet['!cols'] = Array.from({ length: columnCount }, (_, index) => {
    let width = 10
    for (const row of rows) {
      const value = row[index]
      const length = value === null || value === undefined ? 0 : String(value).length
      width = Math.max(width, Math.min(48, length + 2))
    }
    return { wch: width }
  })

  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, sheet, sheetName.slice(0, 31))
  const buffer = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' })

  return new Response(buffer, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="' + filename + '"',
      'Cache-Control': 'no-store',
    },
  })
}

export function safeExportName(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return slug || 'hasil'
}
