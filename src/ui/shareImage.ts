// Cards as a PNG for sharing (§10-7 "이미지로 공유하기"): the draft card, a right guess, a hidden talent.
// Canvas only, no libraries.

export interface CardImage {
  top: string
  name: string
  headline: string
  /** Before and after: [label, grade]. */
  boxes: [[string, string], [string, string]]
  story: string[]
}

const W = 1080
const H = 1350

export async function drawCard(c: CardImage): Promise<Blob> {
  await document.fonts?.ready
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const x = canvas.getContext('2d')!
  const font = (w: number, px: number) => `${w} ${px}px Paperlogy, sans-serif`
  x.fillStyle = '#F2F4F6'
  x.fillRect(0, 0, W, H)
  x.fillStyle = '#FFFFFF'
  roundRect(x, 60, 60, W - 120, H - 120, 56)
  x.fill()

  x.fillStyle = '#6B7684'
  x.font = font(600, 36)
  x.fillText(c.top, 130, 170)
  x.fillStyle = '#191F28'
  x.font = font(800, 84)
  x.fillText(c.name, 130, 290)
  x.fillStyle = '#1B64DA'
  x.font = font(800, 64)
  x.fillText(c.headline, 130, 400)

  const box = (bx: number, label: string, grade: string, pot: boolean) => {
    x.fillStyle = pot ? '#E8F3FF' : '#F2F4F6'
    roundRect(x, bx, 470, 380, 240, 36)
    x.fill()
    x.fillStyle = pot ? '#1B64DA' : '#4E5968'
    x.font = font(600, 34)
    x.fillText(label, bx + 40, 530)
    x.font = font(800, 140)
    x.fillText(grade, bx + 40, 670)
  }
  box(130, ...c.boxes[0], false)
  box(570, ...c.boxes[1], true)

  x.font = font(500, 36)
  let y = 810
  for (const line of c.story) {
    x.fillStyle = '#4E5968'
    for (const l of wrap(x, line, W - 260)) {
      x.fillText(l, 130, y)
      y += 52
    }
    y += 24
  }
  x.fillStyle = '#6B7684'
  x.font = font(600, 30)
  x.fillText('떡잎 - 고교야구 감독', 130, H - 120)

  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('toBlob'))), 'image/png'))
}

function roundRect(x: CanvasRenderingContext2D, a: number, b: number, w: number, h: number, r: number) {
  x.beginPath()
  x.moveTo(a + r, b)
  x.arcTo(a + w, b, a + w, b + h, r)
  x.arcTo(a + w, b + h, a, b + h, r)
  x.arcTo(a, b + h, a, b, r)
  x.arcTo(a, b, a + w, b, r)
  x.closePath()
}

function wrap(x: CanvasRenderingContext2D, text: string, max: number): string[] {
  const out: string[] = []
  let cur = ''
  for (const ch of text) {
    if (x.measureText(cur + ch).width > max && cur) {
      out.push(cur)
      cur = ch.trimStart()
    } else cur += ch
  }
  if (cur) out.push(cur)
  return out
}

/** Share sheet when the browser can share files; a download when it can't or refuses. */
export async function shareOrDownload(blob: Blob, filename: string): Promise<void> {
  const file = new File([blob], filename, { type: 'image/png' })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return
    } catch (e) {
      // Closed by the player: done. Refused (the tap too long ago, a frame without the right): download it.
      if (e instanceof DOMException && e.name === 'AbortError') return
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
