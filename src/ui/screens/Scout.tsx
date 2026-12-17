// 스카우트 (v0.1: 전학 창구만, §7.4). Full scouting of other schools is v0.2.

import { useState } from 'react'
import { POSITION_LABEL, TRANSFER } from '../../engine/constants.ts'
import { acceptTransfer, currentMonth, transferOffers } from '../../engine/season.ts'
import { PERSONALITIES } from '../../engine/personality.ts'
import { GradePair, Sheet } from '../components/common.tsx'
import { objParticle } from '../format.ts'
import { useRun } from '../gameContext.ts'
import { useNav } from '../nav.tsx'

export function Scout() {
  const g = useRun()
  const nav = useNav()
  const s = g.state
  const offers = transferOffers(s)
  const [take, setTake] = useState<string | null>(null)
  const { month } = currentMonth(s)
  const next = month < 8 && month >= 2 ? 8 : 1
  const chosen = offers.find((o) => o.player.id === take)

  return (
    <main className="app stack-lg">
      <h1 className="title">스카우트</h1>
      {offers.length > 0 ? (
        <>
          <p className="callout callout--warn p">
            전학 창구가 열렸다. 이번 달 안에 한 명만 데려올 수 있다. 데려온 선수는 {TRANSFER.ineligibleMonths}개월 동안 대회에 못 나간다.
          </p>
          <section className="card">
            <h2 className="h2">전학을 원하는 선수</h2>
            {offers.map(({ player: p, school, rumor }) => (
              <div key={p.id} className="row" style={{ cursor: 'default' }}>
                <button type="button" className="row__main" style={{ border: 0, background: 'none', textAlign: 'left', cursor: 'pointer', padding: 0 }}
                  onClick={() => nav.push({ kind: 'player', id: p.id })}>
                  <span className="row__name">{p.name} <GradePair p={p} /></span>
                  <span className="row__sub">{school.name} {p.schoolYear}학년 · {POSITION_LABEL[p.position]} · 벤치{p.personality ? ` · ${PERSONALITIES[p.personality].name}` : ''}</span>
                  {rumor && <span className="row__sub">{rumor}</span>}
                </button>
                <button type="button" className="btn-small" onClick={() => setTake(p.id)}>데려오기</button>
              </div>
            ))}
            <p className="p faint" style={{ marginTop: 8 }}>이름을 누르면 포지션별 잠재력을 볼 수 있다. 잠재력이 높아도 그만큼 크는지는 사람마다 다르다. 전 학교 코치의 말은 대개 맞지만 늘 맞지는 않는다. 관찰로 더 확인할 수 있다.</p>
          </section>
        </>
      ) : (
        <section className="card stack">
          <h2 className="h2">전학 창구</h2>
          <p className="p muted">다른 학교 선수의 전학은 1월과 8월에만 받을 수 있다. 다음 창구는 {next}월.</p>
          <p className="p faint">타교 선수 관찰은 다음 업데이트에서 열린다.</p>
        </section>
      )}

      {chosen && (
        <Sheet title={`${chosen.player.name}${objParticle(chosen.player.name)} 데려올까요?`} onClose={() => setTake(null)}>
          <p className="p muted">
            {chosen.school.name}에서 온다. 이번 창구에서는 더 데려올 수 없고, {TRANSFER.ineligibleMonths}개월 동안 대회에 나갈 수 없다.
          </p>
          <button type="button" className="btn-primary" onClick={() => {
            g.act((st) => { acceptTransfer(st, chosen.player.id) }, 'transfer')
            setTake(null)
            nav.push({ kind: 'player', id: chosen.player.id })
          }}>데려오기</button>
          <button type="button" className="btn-text" onClick={() => setTake(null)}>취소</button>
        </Sheet>
      )}
    </main>
  )
}
