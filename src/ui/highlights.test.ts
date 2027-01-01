import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { playHighlights } from './highlights.ts'

describe('the 5-step broadcast (v2.3 P0-3)', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })
  const run = () => {
    const log: (number | 'done')[] = []
    const player = playHighlights([1, 2, 3, 4, 5], { onStep: (n) => log.push(n), onDone: () => log.push('done') })
    return { log, player }
  }

  it('shows a line every 0.35 s and holds the last one 0.6 s', () => {
    const { log } = run()
    expect(log).toEqual([1])
    vi.advanceTimersByTime(349)
    expect(log).toEqual([1])
    vi.advanceTimersByTime(1)
    expect(log).toEqual([1, 2])
    vi.advanceTimersByTime(350 * 3)
    expect(log).toEqual([1, 2, 3, 4, 5])
    vi.advanceTimersByTime(599)
    expect(log).not.toContain('done')
    vi.advanceTimersByTime(1)
    expect(log).toEqual([1, 2, 3, 4, 5, 'done'])
  })

  it('[스킵] shows everything at once, exactly once', () => {
    const { log, player } = run()
    vi.advanceTimersByTime(400)
    player.skip()
    expect(log).toEqual([1, 2, 5, 'done'])
    vi.advanceTimersByTime(5000)
    expect(log).toEqual([1, 2, 5, 'done'])
  })
})
