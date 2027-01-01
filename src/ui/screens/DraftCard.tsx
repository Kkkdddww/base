// 드래프트 카드 (§10-7): pick, entry → graduation grade, four story lines, share as image.

import { useState } from 'react'
import { track } from '../../analytics/index.ts'
import { SYSTEMS } from '../../engine/constants.ts'
import { draftStory } from '../../engine/draft.ts'
import { userSchool } from '../../engine/season.ts'
import { TopBar } from '../components/common.tsx'
import { Icon } from '../components/Icon.tsx'
import { dateLabel } from '../format.ts'
import { useRun } from '../gameContext.ts'
import { useNav } from '../nav.tsx'
import { drawCard, shareOrDownload } from '../shareImage.ts'

const STORY_LABEL = ['입학', '성장', '대회', '진로']

export function DraftCard({ playerId }: { playerId: string }) {
  const { state: s } = useRun()
  const nav = useNav()
  const [busy, setBusy] = useState(false)
  const d = s.draftHistory.find((x) => x.playerId === playerId)
  if (!d) {
    return (
      <main className="app app--bare stack"><TopBar title="드래프트 카드" onBack={nav.back} /><p className="p muted">카드가 없다.</p></main>
    )
  }
  const p = s.alumni.find((x) => x.id === playerId)
  const story = draftStory(d, p, SYSTEMS.observation ? s.discovery : undefined)
  const headline = d.pick !== null ? `${d.round}라운드 · 전체 ${d.pick}순위` : '미지명 · 대학 진학'
  // Only the day's own freshmen carry "12/16 신입생" (compared across players who started that day, §2).
  const date = d.runYear === 3 && !p?.transfer ? `${dateLabel(s.dateSeed)} 신입생` : `${dateLabel(s.dateSeed)} 부임 · ${d.runYear ?? ''}년차 드래프트`
  const school = userSchool(s).name

  const share = async () => {
    track('share_click', { type: 'draft_card' })
    setBusy(true)
    try {
      const blob = await drawCard({ top: `${date} · ${school}`, name: d.name, headline, boxes: [['입학', d.entryGrade], ['졸업', d.finalGrade]], story })
      await shareOrDownload(blob, `draft-${d.name}.png`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="app app--bare stack-lg">
      <TopBar title="드래프트 카드" onBack={nav.back} />
      <article className="draft-card">
        <span className="faint">{date} · {school}</span>
        <div className="stack" style={{ gap: 4 }}>
          <h1 className="title" style={{ fontSize: 28 }}>{d.name}</h1>
          <p className="draft-card__round" style={{ color: d.pick !== null ? 'var(--color-primary-strong)' : 'var(--color-text-sub)' }}>{headline}</p>
        </div>
        <div className="big-grades">
          <div className="big-grade"><div className="big-grade__label">입학</div><div className="big-grade__value">{d.entryGrade}</div></div>
          <div className="big-grade big-grade--pot"><div className="big-grade__label">졸업</div><div className="big-grade__value">{d.finalGrade}</div></div>
        </div>
        <ul className="draft-card__story">
          {story.map((line, i) => (
            <li key={i}><span className="faint">{STORY_LABEL[i]}</span><span>{line}</span></li>
          ))}
        </ul>
      </article>
      <button type="button" className="btn-primary hstack" style={{ justifyContent: 'center' }} disabled={busy} onClick={share}>
        <Icon name="share" size={20} /> 이미지로 공유하기
      </button>
    </main>
  )
}
