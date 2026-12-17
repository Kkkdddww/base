// Screen navigation: four tabs plus a stack of full-screen pages (player card, draft card, freshmen).

import { createContext, useContext } from 'react'

export type Tab = 'office' | 'roster' | 'scout' | 'records'
export type Page =
  | { kind: 'player'; id: string }
  | { kind: 'draft'; playerId: string }
  | { kind: 'freshmen' }
  | { kind: 'report' }

export interface Nav {
  tab: Tab
  setTab: (t: Tab) => void
  push: (p: Page) => void
  back: () => void
}

export const NavCtx = createContext<Nav | null>(null)

export function useNav(): Nav {
  const v = useContext(NavCtx)
  if (!v) throw new Error('Nav missing')
  return v
}
