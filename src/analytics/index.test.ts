import { afterEach, describe, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('the app tracker', () => {
  it('opens where the browser refuses storage', async () => {
    const was = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('SecurityError') } })
    try {
      const { tracker } = await import('./index.ts')
      expect(tracker.isReturning).toBe(false)
      expect(tracker.newRun()).toMatch(/^[0-9a-f-]{36}$/)
    } finally {
      if (was) Object.defineProperty(globalThis, 'localStorage', was)
      else Reflect.deleteProperty(globalThis, 'localStorage')
    }
  })
})
