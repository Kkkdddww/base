// Line icons (CLAUDE.md §10: 선 아이콘, no emoji). 24px grid, 1.8 stroke.

const PATHS = {
  office: 'M4 20V8l8-4 8 4v12M9 20v-6h6v6M4 20h16',
  team: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 20c.6-3.4 3.2-5.5 6.5-5.5s5.9 2.1 6.5 5.5M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.8c1.9.7 3.1 2.6 3.5 5.2',
  scout: 'M10.5 18a7.5 7.5 0 1 0 0-15 7.5 7.5 0 0 0 0 15ZM16 16l5 5',
  records: 'M7 4h10v4a5 5 0 0 1-10 0V4ZM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4M12 13v4M8 20h8M9 17h6',
  back: 'M15 5l-7 7 7 7',
  lock: 'M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z',
  share: 'M12 15V3M7 8l5-5 5 5M5 13v7h14v-7',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  swap: 'M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4',
  chevron: 'M9 5l7 7-7 7',
  // ◎ ○ △: drawn, because fonts disagree on their size.
  good: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
  even: 'M12 20.5a8.5 8.5 0 1 0 0-17 8.5 8.5 0 0 0 0 17Z',
  bad: 'M12 4l9 16H3z',
  ball: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM6 5.4c2.4 3.9 2.4 9.3 0 13.2M18 5.4c-2.4 3.9-2.4 9.3 0 13.2',
  star: 'M12 3.5l2.6 5.5 6 .8-4.4 4.2 1.1 6L12 17.1 6.7 20l1.1-6L3.4 9.8l6-.8z',
  medal: 'M12 21a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11ZM9.4 10.6 6 3h12l-3.4 7.6',
  flag: 'M6 21V4h12l-3 4 3 4H6',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12ZM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
} as const

export type IconName = keyof typeof PATHS

export function Icon({ name, size = 24, label }: { name: IconName; size?: number; label?: string }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}
      strokeLinecap="round" strokeLinejoin="round" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}
    >
      <path d={PATHS[name]} />
    </svg>
  )
}
