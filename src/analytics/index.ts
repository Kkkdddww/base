// The app's tracker, configured from Vite env. Import `track` from here in UI code.

import { createTracker, referrerHost } from './track.ts'

export const tracker = createTracker({
  url: import.meta.env.VITE_SUPABASE_URL as string | undefined,
  anonKey: import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined,
  appVersion: __APP_VERSION__,
  storage: typeof localStorage !== 'undefined' ? localStorage : undefined,
  debug: import.meta.env.DEV,
})

export const track = tracker.track

/** Call once at startup: begins flushing and records `app_open`. */
export function startAnalytics(): void {
  tracker.start()
  track('app_open', { is_returning: tracker.isReturning, referrer: referrerHost(document.referrer) })
}

export { reportEvents } from './fromReport.ts'
export type { AdPlacement, DecisionType } from './events.ts'
