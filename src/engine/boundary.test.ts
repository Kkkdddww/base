import { describe, expect, it } from 'vitest'

// CLAUDE.md §3: the engine is pure TypeScript, reused as-is in the app. §14: it never knows analytics.
const sources = import.meta.glob<string>('./*.ts', { query: '?raw', import: 'default', eager: true })

describe('engine boundary', () => {
  it('imports only sibling engine files (no React, UI, analytics) and no browser storage', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(10)
    for (const [f, src] of Object.entries(sources)) {
      const imports = [...src.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1])
      for (const i of imports) expect(i.startsWith('./') || i === 'vitest', `${f}: ${i}`).toBe(true)
      if (!f.endsWith('.test.ts')) expect(src.includes('localStorage'), `${f} uses localStorage`).toBe(false)
    }
  })
})
