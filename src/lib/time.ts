export const TZ_OFFSET_MS = 7 * 60 * 60 * 1000 // WIB (UTC+7)

export function now(): number {
  return Date.now()
}

const dtf = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

const df = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  day: '2-digit',
  month: 'short',
  year: 'numeric',
})

const tf = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

export function fmtDateTime(ms: number | null | undefined): string {
  if (!ms) return '—'
  return dtf.format(new Date(ms)).replace(/\./g, ':') + ' WIB'
}

export function fmtDate(ms: number | null | undefined): string {
  if (!ms) return '—'
  return df.format(new Date(ms))
}

export function fmtTime(ms: number | null | undefined): string {
  if (!ms) return '—'
  return tf.format(new Date(ms)).replace(/\./g, ':')
}

/** epoch ms -> nilai untuk <input type="datetime-local"> dalam WIB */
export function toLocalInput(ms: number | null | undefined): string {
  if (!ms) return ''
  return new Date(ms + TZ_OFFSET_MS).toISOString().slice(0, 16)
}

/** nilai datetime-local (dianggap WIB) -> epoch ms */
export function fromLocalInput(value: string | null | undefined): number | null {
  if (!value) return null
  const normalized = value.length === 16 ? `${value}:00` : value
  const asUtc = Date.parse(`${normalized}Z`)
  if (Number.isNaN(asUtc)) return null
  return asUtc - TZ_OFFSET_MS
}

export function fmtDuration(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) return `${h}j ${String(m).padStart(2, '0')}m`
  return `${m}m ${String(s).padStart(2, '0')}dtk`
}

export function clock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const mm = String(m).padStart(2, '0')
  const ss = String(s).padStart(2, '0')
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}

export function relativeTime(ms: number | null | undefined): string {
  if (!ms) return '—'
  const diff = Date.now() - ms
  if (diff < 60_000) return 'baru saja'
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} menit lalu`
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} jam lalu`
  return fmtDateTime(ms)
}

export function newId(prefix = ''): string {
  return prefix ? `${prefix}-${crypto.randomUUID()}` : crypto.randomUUID()
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100
}
