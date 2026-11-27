import * as XLSX from 'xlsx'
import { parseCsv } from './csv'
import { normalizeImageInput } from './image'

export const MAX_OPTIONS = 10
export const MAX_IMPORT_QUESTIONS = 60
const MAX_FILE_BYTES = 3 * 1024 * 1024

export type ImportedQuestion = {
  body: string
  image_url: string | null
  image_alt: string | null
  points: number
  options: { body: string; is_correct: number }[]
}

const FIELD_ALIASES: Record<string, string[]> = {
  body: ['soal', 'pertanyaan', 'question', 'teks soal'],
  image: ['gambar', 'image', 'url gambar', 'gambar url', 'foto'],
  alt: ['alt', 'teks alternatif', 'gambar alt', 'alt gambar'],
  points: ['bobot', 'poin', 'points', 'nilai', 'skor'],
  key: ['kunci', 'kunci jawaban', 'jawaban benar', 'jawaban', 'correct', 'answer'],
}

const OPTION_HEADER = /^(opsi|pilihan|option)\s*([a-j]|10|[1-9])$/

function normalize(value: string): string {
  return value.trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ')
}

/** Baca .xlsx/.xls dengan SheetJS, .csv dengan parser CSV bawaan (mendukung ; dan ,). */
export async function readSheetRows(file: File): Promise<{ rows: string[][] } | { error: string }> {
  const name = (file.name || '').toLowerCase()
  if (file.size === 0) return { error: 'Berkas kosong.' }
  if (file.size > MAX_FILE_BYTES) return { error: 'Berkas terlalu besar (maksimal 3 MB).' }

  try {
    if (name.endsWith('.csv') || name.endsWith('.txt')) {
      const text = await file.text()
      const rows = parseCsv(text)
      return { rows: rows.map((row) => row.map((cell) => String(cell ?? '').trim())) }
    }
    if (!name.endsWith('.xlsx') && !name.endsWith('.xls')) {
      return { error: 'Format berkas harus .xlsx, .xls, atau .csv.' }
    }
    const buffer = await file.arrayBuffer()
    const workbook = XLSX.read(new Uint8Array(buffer), { type: 'array' })
    const sheetName = workbook.SheetNames[0]
    if (!sheetName) return { error: 'Berkas tidak memiliki sheet.' }
    const sheet = workbook.Sheets[sheetName]
    const raw = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      raw: false,
      defval: '',
      blankrows: false,
    })
    const rows = raw.map((row) => (row ?? []).map((cell) => String(cell ?? '').trim()))
    return { rows }
  } catch {
    return { error: 'Berkas tidak bisa dibaca. Gunakan .xlsx, .xls, atau .csv.' }
  }
}

function resolveKey(raw: string, optionTexts: string[]): number {
  const value = raw.trim()
  if (!value) return -1
  const upper = value.toUpperCase()
  if (/^[A-J]$/.test(upper)) return upper.charCodeAt(0) - 65
  if (/^\d+$/.test(value)) return Number(value) - 1
  const matched = optionTexts.findIndex((text) => text.trim().toLowerCase() === value.toLowerCase())
  return matched
}

/**
 * Ubah baris sheet menjadi soal. Baris pertama wajib header:
 * soal, opsi_a..opsi_j (atau opsi_1..opsi_10), kunci, bobot, gambar, alt.
 */
export function buildImportedQuestions(
  rows: string[][],
): { error: string } | { questions: ImportedQuestion[]; problems: string[] } {
  if (rows.length < 2) {
    return { error: 'Sheet harus berisi baris header dan minimal satu baris soal.' }
  }

  const header = rows[0].map(normalize)
  const fieldIndex: Record<string, number> = {}
  const optionColumns: number[] = []

  header.forEach((cell, i) => {
    if (!cell) return
    for (const [field, aliases] of Object.entries(FIELD_ALIASES)) {
      if (fieldIndex[field] === undefined && aliases.includes(cell)) fieldIndex[field] = i
    }
    if (OPTION_HEADER.test(cell) && !optionColumns.includes(i)) optionColumns.push(i)
  })

  if (fieldIndex.body === undefined || fieldIndex.key === undefined || optionColumns.length < 2) {
    return {
      error:
        'Baris pertama harus header: soal, opsi_a, opsi_b, opsi_c, opsi_d, kunci, bobot (opsional), gambar (opsional). Unduh template untuk contoh.',
    }
  }

  const questions: ImportedQuestion[] = []
  const problems: string[] = []
  const value = (row: string[], field: string): string => {
    const idx = fieldIndex[field]
    return idx === undefined ? '' : (row[idx] ?? '').trim()
  }

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i]
    const excelRow = i + 1
    const body = value(row, 'body')
    if (!body) continue

    const optionCells = optionColumns
      .map((idx) => ({ idx, text: (row[idx] ?? '').trim() }))
      .filter((entry) => entry.text.length > 0)

    if (optionCells.length < 2) {
      problems.push(`baris ${excelRow}: minimal dua opsi terisi`)
      continue
    }
    if (optionCells.length > MAX_OPTIONS) {
      problems.push(`baris ${excelRow}: maksimal ${MAX_OPTIONS} opsi`)
      continue
    }

    const keyIndex = resolveKey(value(row, 'key'), optionCells.map((entry) => entry.text))
    if (keyIndex < 0 || keyIndex >= optionCells.length) {
      problems.push(`baris ${excelRow}: kunci jawaban "${value(row, 'key')}" tidak cocok dengan opsi`)
      continue
    }

    const pointsRaw = Number.parseFloat(value(row, 'points').replace(',', '.'))
    const points = Number.isFinite(pointsRaw) && pointsRaw > 0 && pointsRaw <= 100 ? pointsRaw : 1

    let imageUrl: string | null = null
    try {
      imageUrl = normalizeImageInput(value(row, 'image'))
    } catch (err) {
      problems.push(`baris ${excelRow}: ${err instanceof Error ? err.message : 'gambar tidak valid'}`)
      continue
    }

    questions.push({
      body,
      image_url: imageUrl,
      image_alt: value(row, 'alt') || null,
      points,
      options: optionCells.map((entry, index) => ({
        body: entry.text,
        is_correct: index === keyIndex ? 1 : 0,
      })),
    })
  }

  if (!questions.length && !problems.length) {
    return { error: 'Tidak ada baris soal yang terbaca.' }
  }
  return { questions, problems }
}
