import type { Context } from 'hono'
import type { AppEnv, Flash } from '../types'

export async function formData(c: Context<AppEnv>): Promise<Record<string, string>> {
  const body = await c.req.parseBody()
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(body)) {
    out[key] = typeof value === 'string' ? value : ''
  }
  return out
}

export async function formAll(c: Context<AppEnv>): Promise<Record<string, string[]>> {
  const body = await c.req.parseBody({ all: true })
  const out: Record<string, string[]> = {}
  for (const [key, value] of Object.entries(body)) {
    const list = Array.isArray(value) ? value : [value]
    out[key] = list.map((v) => (typeof v === 'string' ? v : ''))
  }
  return out
}

export function pick(data: Record<string, string[]>, name: string, fallback = ''): string {
  const list = data[name]
  if (!list || !list.length) return fallback
  return (list[list.length - 1] ?? fallback).trim()
}

export function pickAll(data: Record<string, string[]>, name: string): string[] {
  return (data[name] ?? []).map((v) => v.trim()).filter(Boolean)
}

export function field(data: Record<string, string>, name: string, fallback = ''): string {
  const value = data[name]
  return typeof value === 'string' ? value.trim() : fallback
}

export function intField(data: Record<string, string>, name: string, fallback: number): number {
  const parsed = Number.parseInt(field(data, name), 10)
  return Number.isFinite(parsed) ? parsed : fallback
}

export function floatField(data: Record<string, string>, name: string, fallback: number): number {
  const parsed = Number.parseFloat(field(data, name).replace(',', '.'))
  return Number.isFinite(parsed) ? parsed : fallback
}

export function boolField(data: Record<string, string>, name: string): boolean {
  const value = data[name]
  return value === '1' || value === 'on' || value === 'true'
}

export function flashFrom(c: Context<AppEnv>): Flash {
  const raw = c.req.query('flash')
  if (!raw) return null
  const idx = raw.indexOf(':')
  if (idx < 0) return { tone: 'info', text: raw }
  const tone = raw.slice(0, idx)
  const text = raw.slice(idx + 1)
  if (tone !== 'ok' && tone !== 'error' && tone !== 'info') return { tone: 'info', text }
  return { tone, text }
}

export function redirectFlash(
  c: Context<AppEnv>,
  path: string,
  tone: 'ok' | 'error' | 'info',
  message: string,
): Response {
  const [base, hash] = path.split('#')
  const separator = base.includes('?') ? '&' : '?'
  const target = `${base}${separator}flash=${tone}:${encodeURIComponent(message)}${
    hash ? `#${hash}` : ''
  }`
  return c.redirect(target, 303)
}

export function clientIp(c: Context<AppEnv>): string | null {
  return (
    c.req.header('cf-connecting-ip') ??
    c.req.header('x-forwarded-for')?.split(',')[0]?.trim() ??
    null
  )
}

export function isSecure(url: string): boolean {
  return new URL(url).protocol === 'https:'
}
