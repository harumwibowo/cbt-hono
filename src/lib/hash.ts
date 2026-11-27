const enc = new TextEncoder()

const ITERATIONS = 100_000
const KEY_LEN = 256

function toHex(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf)
  let out = ''
  for (const b of bytes) out += b.toString(16).padStart(2, '0')
  return out
}

function randomHex(bytes: number): string {
  const arr = crypto.getRandomValues(new Uint8Array(bytes))
  return toHex(arr)
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', enc.encode(value))
  return toHex(digest)
}

async function pbkdf2(password: string, saltHex: string): Promise<string> {
  const salt = new Uint8Array(saltHex.match(/.{2}/g)!.map((h) => parseInt(h, 16)))
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS },
    key,
    KEY_LEN,
  )
  return toHex(bits)
}

/** Format: pbkdf2$sha256$<iterasi>$<saltHex>$<hashHex> */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomHex(16)
  const hash = await pbkdf2(password, salt)
  return `pbkdf2$sha256$${ITERATIONS}$${salt}$${hash}`
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split('$')
  if (parts.length !== 5 || parts[0] !== 'pbkdf2' || parts[1] !== 'sha256') return false
  const salt = parts[3]
  const expected = parts[4]
  const actual = await pbkdf2(password, salt)
  return timingSafeEqual(actual, expected)
}

export function randomToken(bytes = 32): string {
  return randomHex(bytes)
}
