// Anonymous event recording (CLAUDE.md §14). The engine never imports this; UI handlers call `track`.
// Rows go to the Supabase `events` table (insert-only for the anon key). With no config it's a no-op.

import type { EventName, EventProps } from './events.ts'

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface TrackerOptions {
  /** Supabase project URL and anon key. Either missing → events are dropped (local dev). */
  url?: string
  anonKey?: string
  appVersion: string
  storage?: StorageLike
  fetch?: typeof fetch
  uuid?: () => string
  /** Log events to the console (dev builds). */
  debug?: boolean
}

export interface Row {
  anon_id: string
  run_id: string | null
  name: EventName
  props: EventProps[EventName]
  app_version: string
}

const ANON_KEY = 'bm.anon_id'
const FLUSH_MS = 5000
/** Rows per request; keepalive bodies are capped at 64 KB. */
const BATCH = 50

export function createTracker(o: TrackerOptions) {
  const storage = o.storage
  const uuid = o.uuid ?? (() => crypto.randomUUID())
  let stored: string | null = null
  try { stored = storage?.getItem(ANON_KEY) ?? null } catch { /* storage blocked */ }
  const isReturning = stored !== null
  const anonId = stored ?? uuid()
  if (!isReturning) try { storage?.setItem(ANON_KEY, anonId) } catch { /* storage blocked */ }
  const enabled = Boolean(o.url && o.anonKey)
  const send = o.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a))
  let runId: string | null = null
  let queue: Row[] = []

  function track<K extends EventName>(name: K, props: EventProps[K]): void {
    if (o.debug) console.debug('[track]', name, props)
    if (!enabled) return
    queue.push({ anon_id: anonId, run_id: runId, name, props, app_version: o.appVersion })
  }

  /** Send everything queued. Failures are dropped: metrics never block the game. */
  function flush(): void {
    if (!enabled || queue.length === 0) return
    const rows = queue
    queue = []
    for (let i = 0; i < rows.length; i += BATCH) {
      try {
        void send(`${o.url}/rest/v1/events`, {
          method: 'POST',
          keepalive: true,
          headers: {
            apikey: o.anonKey!,
            Authorization: `Bearer ${o.anonKey}`,
            'Content-Type': 'application/json',
            Prefer: 'return=minimal',
          },
          body: JSON.stringify(rows.slice(i, i + BATCH)),
        }).catch(() => {})
      } catch { /* dropped */ }
    }
  }

  /** Flush every 5 s and when the page is hidden (§14). Browser only. */
  function start(): () => void {
    const timer = setInterval(flush, FLUSH_MS)
    const onHide = () => { if (document.visibilityState === 'hidden') flush() }
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onHide)
    if (typeof window !== 'undefined') window.addEventListener('pagehide', flush)
    return () => {
      clearInterval(timer)
      if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onHide)
      if (typeof window !== 'undefined') window.removeEventListener('pagehide', flush)
    }
  }

  return {
    anonId,
    isReturning,
    enabled,
    track,
    flush,
    start,
    /** A new run gets a new id; later events carry it. */
    newRun(): string {
      runId = uuid()
      return runId
    },
    /** Continue a saved run under its stored id. */
    setRun(id: string | null): void {
      runId = id
    },
    pending: () => queue.length,
  }
}

export type Tracker = ReturnType<typeof createTracker>

/** Referrer reduced to its host (no paths or query strings). */
export function referrerHost(referrer: string): string {
  try {
    return referrer ? new URL(referrer).host : ''
  } catch {
    return ''
  }
}
