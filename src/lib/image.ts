/**
 * Normalisasi input gambar guru menjadi satu URL tampilan.
 * Menerima URL https penuh atau ID file Google Drive (atau tautan berbagi Drive).
 */
export function normalizeImageInput(raw: string | null | undefined): string | null {
  if (!raw) return null
  const value = raw.trim()
  if (!value) return null

  if (/^(javascript|data|vbscript|file):/i.test(value)) {
    throw new Error('Skema gambar tidak diizinkan. Gunakan https:// atau ID Google Drive.')
  }

  const driveId = extractDriveId(value)
  if (driveId) return driveThumbUrl(driveId)

  let url: URL
  try {
    url = new URL(value)
  } catch {
    throw new Error('URL gambar tidak valid. Tempel URL https:// lengkap atau ID file Google Drive.')
  }
  if (url.protocol !== 'https:') throw new Error('URL gambar harus memakai https://')
  if (value.length > 2048) throw new Error('URL gambar terlalu panjang (maksimum 2048 karakter).')
  return url.toString()
}

export function driveThumbUrl(id: string): string {
  return `https://drive.google.com/thumbnail?id=${id}&sz=w1000`
}

function extractDriveId(value: string): string | null {
  // ID mentah
  if (/^[A-Za-z0-9_-]{10,}$/.test(value)) return value

  if (/drive\.google\.com|docs\.google\.com/.test(value)) {
    const patterns = [
      /\/file\/d\/([A-Za-z0-9_-]{10,})/,
      /[?&]id=([A-Za-z0-9_-]{10,})/,
      /\/d\/([A-Za-z0-9_-]{10,})/,
    ]
    for (const p of patterns) {
      const m = value.match(p)
      if (m) return m[1]
    }
  }
  return null
}

/** URL gambar yang aman untuk dirender di halaman. */
export function safeImageSrc(value: string | null | undefined): string | null {
  if (!value) return null
  try {
    const url = new URL(value)
    return url.protocol === 'https:' ? url.toString() : null
  } catch {
    return null
  }
}
