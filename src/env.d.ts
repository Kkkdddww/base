/// <reference types="vite/client" />

/** package.json version, injected by vite.config.ts (`app_version` in §14 events). */
declare const __APP_VERSION__: string

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_ANON_KEY?: string
}
