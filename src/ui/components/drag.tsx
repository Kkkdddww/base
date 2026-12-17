// Drag and drop without a library: pointer events for mouse and touch. Touch starts with a long press
// (so the page still scrolls), mouse after a few pixels. A tap still clicks. Sources carry
// `data-drag-id`, targets `data-drop`; the ghost follows the finger and the page scrolls near the edges.

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'

const LONG_PRESS_MS = 280
const TOUCH_SLOP = 8
const MOUSE_SLOP = 5
const EDGE = 90
const EDGE_SPEED = 10

interface Active { id: string; label: string; x: number; y: number; over: string | null }

export interface DragApi {
  /** Spread on a draggable element. */
  source: (id: string, label: string) => {
    'data-drag-id': string
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => void
  }
  /** The drop key under the finger, for highlighting. */
  over: string | null
  dragging: string | null
  ghost: ReactNode
}

export function useDrag(onDrop: (id: string, target: string) => void): DragApi {
  const [active, setActive] = useState<Active | null>(null)
  const ref = useRef<Active | null>(null)
  const dropRef = useRef(onDrop)
  useEffect(() => { dropRef.current = onDrop }, [onDrop])
  const cleanup = useRef<(() => void) | null>(null)

  useEffect(() => () => cleanup.current?.(), [])

  const source = useCallback((id: string, label: string) => ({
    'data-drag-id': id,
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      if (e.button !== 0 || ref.current) return
      const touch = e.pointerType !== 'mouse'
      const sx = e.clientX
      const sy = e.clientY
      let x = sx
      let y = sy
      let started = false
      let timer: number | undefined
      let raf = 0

      const hit = () => {
        const el = document.elementFromPoint(x, y)?.closest('[data-drop]') as HTMLElement | null
        return el?.dataset.drop ?? null
      }
      const update = () => {
        const a = { id, label, x, y, over: hit() }
        ref.current = a
        setActive(a)
      }
      let moved = false // no edge scrolling until the finger has left where it started
      const scroll = () => {
        if (!started) return
        if (!moved && Math.hypot(x - sx, y - sy) > 40) moved = true
        const vh = window.innerHeight
        const dy = !moved ? 0 : y < EDGE ? -EDGE_SPEED : y > vh - EDGE - 60 ? EDGE_SPEED : 0
        if (dy) {
          window.scrollBy(0, dy)
          update()
        }
        raf = requestAnimationFrame(scroll)
      }
      const start = () => {
        started = true
        navigator.vibrate?.(10)
        update()
        raf = requestAnimationFrame(scroll)
      }
      const move = (ev: PointerEvent) => {
        x = ev.clientX
        y = ev.clientY
        const far = Math.hypot(x - sx, y - sy)
        if (!started) {
          if (touch && far > TOUCH_SLOP) end(false) // a scroll, not a drag
          else if (!touch && far > MOUSE_SLOP) start()
          return
        }
        update()
      }
      const blockTouch = (ev: TouchEvent) => { if (started && ev.cancelable) ev.preventDefault() }
      const blockClick = (ev: MouseEvent) => {
        ev.stopPropagation()
        ev.preventDefault()
        window.removeEventListener('click', blockClick, true)
      }
      const end = (drop: boolean) => {
        clearTimeout(timer)
        cancelAnimationFrame(raf)
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', up)
        window.removeEventListener('pointercancel', cancel)
        window.removeEventListener('touchmove', blockTouch)
        window.removeEventListener('contextmenu', blockMenu)
        cleanup.current = null
        const target = started ? hit() : null
        if (started) {
          // The release would also click the source: swallow that one click.
          window.addEventListener('click', blockClick, true)
          setTimeout(() => window.removeEventListener('click', blockClick, true), 0)
        }
        ref.current = null
        setActive(null)
        if (drop && target) dropRef.current(id, target)
      }
      const up = () => end(true)
      const cancel = () => end(false)
      const blockMenu = (ev: Event) => { if (started || touch) ev.preventDefault() }

      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', up)
      window.addEventListener('pointercancel', cancel)
      window.addEventListener('touchmove', blockTouch, { passive: false })
      window.addEventListener('contextmenu', blockMenu)
      cleanup.current = () => end(false)
      if (touch) timer = window.setTimeout(start, LONG_PRESS_MS)
    },
  }), [])

  const ghost = active ? (
    <div className="drag-ghost" style={{ left: active.x, top: active.y }} aria-hidden>{active.label}</div>
  ) : null

  return { source, over: active?.over ?? null, dragging: active?.id ?? null, ghost }
}
