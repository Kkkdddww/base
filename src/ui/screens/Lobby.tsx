// 로비 (§10-1): title, today's freshmen (same for everyone), hall of fame on this device, start.

import { useMemo, useState } from 'react'
import { POSITION_LABEL } from '../../engine/constants.ts'
import { kstDateSeed } from '../../engine/rng.ts'
import { dailyCandidates } from '../../engine/school.ts'
import { currentMonth } from '../../engine/season.ts'
import { GradeBadge, Sheet } from '../components/common.tsx'
import { dateLabel, gradeNow } from '../format.ts'
import { useGame } from '../gameContext.ts'
import { clearSave, readHall, tutorialDone } from '../storage.ts'

/** `onFirst`: this device has not been through the tutorial yet, so a new run starts there. */
export function Lobby({ onFirst }: { onFirst: () => void }) {
  const g = useGame()
  const [today] = useState(() => kstDateSeed(new Date()))
  const candidates = useMemo(() => dailyCandidates(today), [today])
  const [loaded] = useState(() => g.load())
  const [hall] = useState(() => readHall())
  const [confirmNew, setConfirmNew] = useState(false)

  const startNew = () => {
    clearSave()
    if (tutorialDone()) g.start()
    else onFirst()
  }

  const saved = loaded.kind === 'ok' ? loaded.save : null
  const at = saved ? currentMonth(saved.state) : null

  return (
    <main className="app app--bare stack-lg">
      <div className="stack">
        <h1 className="lobby-title">떡잎<span className="lobby-sub">고교야구 감독</span></h1>
        <p className="p muted">전국 꼴찌 야구부. 당신에게는 선수의 재능이 보인다. 3년 안에 정상으로.</p>
      </div>

      <section className="card stack">
        <div className="spread">
          <h2 className="h2">오늘의 신입생</h2>
          <span className="faint">{dateLabel(today)} · 모두에게 같은 명단</span>
        </div>
        <p className="p">이 중 한 명은 지금 F인데, A 이상까지 클 수 있다. 누구일까?</p>
        <p className="p faint">지금 실력만 보인다. 부임하면 클 수 있는 끝이 범위로 보이고, 7명을 고른다.</p>
        <ul className="list-plain" style={{ gridTemplateColumns: '1fr 1fr', display: 'grid' }}>
          {candidates.map((p) => (
            <li key={p.id} className="hstack">
              <GradeBadge grade={gradeNow(p)} size="sm" />
              <span>
                <span style={{ fontWeight: 700 }}>{p.name}</span>
                <span className="faint"> {POSITION_LABEL[p.position]}</span>
              </span>
            </li>
          ))}
        </ul>
      </section>

      {hall.length > 0 && (
        <section className="card stack">
          <h2 className="h2">명예의 전당</h2>
          <ul className="list-plain">
            {hall.slice(0, 5).map((h) => (
              <li key={h.finishedAt} className="spread">
                <span>
                  <span style={{ fontWeight: 700 }}>{h.dateLabel} 신입생</span>
                  <span className="faint"> · 최종 {h.finalRank}위</span>
                </span>
                <span className="muted">{h.best}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {loaded.kind === 'old' && (
        <p className="callout callout--warn p">게임이 업데이트되어 이전 기록을 이어 할 수 없다. 새로 부임해 주세요.</p>
      )}

      <div className="stack">
        {saved && at ? (
          <>
            <button type="button" className="btn-primary" onClick={() => g.resume(saved)}>
              이어하기 · {at.runYear}년차 {at.month}월
            </button>
            <button type="button" className="btn-text" onClick={() => setConfirmNew(true)}>새로 부임하기</button>
          </>
        ) : (
          <button type="button" className="btn-primary" onClick={startNew}>{tutorialDone() ? '바로 시작' : '감독 부임하기'}</button>
        )}
      </div>

      {confirmNew && (
        <Sheet title="새로 부임할까요?" onClose={() => setConfirmNew(false)}>
          <p className="p muted">지금 하던 판은 지워진다.</p>
          <button type="button" className="btn-primary" onClick={startNew}>새로 부임하기</button>
          <button type="button" className="btn-text" onClick={() => setConfirmNew(false)}>취소</button>
        </Sheet>
      )}
    </main>
  )
}
