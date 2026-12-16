import { describe, expect, it } from 'vitest'
import { createTracker, referrerHost, type StorageLike } from './track.ts'

function memStorage(init: Record<string, string> = {}): StorageLike & { data: Record<string, string> } {
  const data = { ...init }
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v } }
}

function fakeFetch() {
  const calls: { url: string; init: RequestInit }[] = []
  const f = ((url: string, init: RequestInit) => {
    calls.push({ url, init })
    return Promise.resolve(new Response(null, { status: 201 }))
  }) as unknown as typeof fetch
  return { f, calls }
}

let n = 0
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`

describe('track (§14)', () => {
  it('is a no-op without Supabase config', () => {
    const { f, calls } = fakeFetch()
    const t = createTracker({ appVersion: '0.1.0', fetch: f, uuid })
    t.track('app_open', { is_returning: false, referrer: '' })
    t.flush()
    expect(t.enabled).toBe(false)
    expect(calls).toHaveLength(0)
  })

  it('keeps one anonymous id per device and reports returning visits', () => {
    const storage = memStorage()
    const a = createTracker({ appVersion: '0.1.0', storage, uuid })
    expect(a.isReturning).toBe(false)
    const b = createTracker({ appVersion: '0.1.0', storage, uuid })
    expect(b.isReturning).toBe(true)
    expect(b.anonId).toBe(a.anonId)
  })

  it('batches rows with anon id, run id and version, insert-only request', () => {
    const { f, calls } = fakeFetch()
    const t = createTracker({ url: 'https://x.supabase.co', anonKey: 'anon', appVersion: '0.1.0', fetch: f, storage: memStorage(), uuid })
    t.track('app_open', { is_returning: false, referrer: '' })
    const run = t.newRun()
    t.track('run_start', { seed_date: 20261216 })
    t.track('month_advance', { year: 1, month: 3, skipped: false })
    expect(t.pending()).toBe(3)
    t.flush()
    expect(t.pending()).toBe(0)
    expect(calls).toHaveLength(1)
    const { url, init } = calls[0]
    expect(url).toBe('https://x.supabase.co/rest/v1/events')
    expect(init.method).toBe('POST')
    expect(init.keepalive).toBe(true)
    expect((init.headers as Record<string, string>).Prefer).toBe('return=minimal')
    const rows = JSON.parse(init.body as string)
    expect(rows.map((r: { name: string }) => r.name)).toEqual(['app_open', 'run_start', 'month_advance'])
    expect(rows[0].run_id).toBeNull()
    expect(rows[1].run_id).toBe(run)
    expect(rows.every((r: { anon_id: string; app_version: string }) => r.anon_id === t.anonId && r.app_version === '0.1.0')).toBe(true)
    // Nothing personal: only these keys leave the device.
    expect(Object.keys(rows[0]).sort()).toEqual(['anon_id', 'app_version', 'name', 'props', 'run_id'])
  })

  it('splits big queues and never throws when sending fails', () => {
    const calls: unknown[] = []
    const failing = ((_u: string, i: RequestInit) => {
      calls.push(i)
      return Promise.reject(new Error('offline'))
    }) as unknown as typeof fetch
    const t = createTracker({ url: 'https://x', anonKey: 'k', appVersion: '0', fetch: failing, uuid })
    for (let i = 0; i < 120; i++) t.track('decision', { type: 'training' })
    expect(() => t.flush()).not.toThrow()
    expect(calls).toHaveLength(3)
    expect(t.pending()).toBe(0)
  })

  it('works when storage is blocked', () => {
    const blocked: StorageLike = { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') } }
    const t = createTracker({ appVersion: '0', storage: blocked, uuid })
    expect(t.anonId).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('keeps only the referrer host', () => {
    expect(referrerHost('https://news.example.com/a/b?q=secret')).toBe('news.example.com')
    expect(referrerHost('')).toBe('')
    expect(referrerHost('not a url')).toBe('')
  })
})
