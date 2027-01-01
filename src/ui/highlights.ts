// The 5-step broadcast timer (v2.3 §3.4.3): one line every 0.35 s, the last one held 0.6 s.

export interface PlayOptions {
  /** ms between lines. */
  interval?: number
  /** ms the last line stays before it is over. */
  hold?: number
  skippable?: boolean
  /** How many lines are on the screen now (from 1). */
  onStep: (shown: number) => void
  onDone: () => void
}

/** Starts at once. `skip` shows every line now; `stop` ends it without calling anything again. */
export function playHighlights(lines: readonly unknown[], { interval = 350, hold = 600, skippable = true, onStep, onDone }: PlayOptions) {
  let shown = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  const next = () => {
    onStep(++shown)
    timer = shown < lines.length ? setTimeout(next, interval) : setTimeout(onDone, hold)
  }
  next()
  const stop = () => clearTimeout(timer)
  return {
    stop,
    skip: () => {
      if (!skippable) return
      stop()
      shown = lines.length
      onStep(shown)
      onDone()
    },
  }
}
