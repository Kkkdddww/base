import { afterEach, describe, expect, it, vi } from 'vitest'
import { shareOrDownload } from './shareImage.ts'

afterEach(() => vi.unstubAllGlobals())

/** Runs it once in a browser whose share sheet answers like `share`; was the file downloaded instead? */
async function downloads(share?: () => Promise<void>): Promise<boolean> {
  const a = { href: '', download: '', click: vi.fn() }
  vi.stubGlobal('document', { createElement: () => a })
  vi.stubGlobal('navigator', share ? { canShare: () => true, share } : {})
  await shareOrDownload(new Blob(['x'], { type: 'image/png' }), 'card.png')
  return a.click.mock.calls.length === 1 && a.download === 'card.png'
}

describe('shareOrDownload', () => {
  it('downloads only when the sheet cannot be used, not when the player closes it', async () => {
    expect(await downloads(() => Promise.resolve())).toBe(false)
    expect(await downloads(() => Promise.reject(new DOMException('closed', 'AbortError')))).toBe(false)
    expect(await downloads(() => Promise.reject(new DOMException('refused', 'NotAllowedError')))).toBe(true)
    expect(await downloads()).toBe(true)
  })
})
