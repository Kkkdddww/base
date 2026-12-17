// 숨은 재능 (고도화 1~3단계) on the player card: what the manager knows (stages, notes), the
// observation buttons that spend this month's points, plain facts learned, and specialized training
// for discovered talents. Everything comes through the engine's talentView: never Player.talents.

import { useState } from 'react'
import { POSITION_LABEL } from '../../engine/constants.ts'
import { talentView } from '../../engine/discovery.ts'
import { masteryProgress, TRAINING_NAME, trainingBlock } from '../../engine/mastery.ts'
import { canObserve, OBSERVATION_COST, OBSERVATION_LABEL, type ObservationKind } from '../../engine/observation.ts'
import { observePlayer } from '../../engine/season.ts'
import type { FieldPos, Player } from '../../engine/types.ts'
import { Chip, Sheet } from '../components/common.tsx'
import { ALL_POSITIONS } from '../format.ts'
import { useRun } from '../gameContext.ts'

const KINDS: ObservationKind[] = ['training', 'analysis', 'positionTest']
const KIND_HELP: Record<ObservationKind, string> = {
  training: '지금 포지션에서 하는 훈련을 본다',
  analysis: '모든 면을 자세히 본다. 잘 안 보이는 재능에 강하다',
  positionTest: '다른 자리에 세워 본다. 그 자리에서만 드러나는 재능이 있다',
}

export function TalentCard({ p, own }: { p: Player; own: boolean }) {
  const g = useRun()
  const s = g.state
  const view = talentView(s.discovery, p)
  const facts = s.observation.facts[p.id] ?? []
  const [result, setResult] = useState<string[]>([])
  const [testing, setTesting] = useState(false)

  const look = (kind: ObservationKind, pos?: FieldPos | 'P') => {
    let lines: string[] = []
    g.act((st) => { lines = observePlayer(st, p.id, kind, pos).lines }, 'observe')
    setResult(lines)
    setTesting(false)
  }

  const discovered = view.leads.filter((l) => l.talentId && !l.closed)
  const setTraining = (id: Player['talentFocus']) =>
    g.act((st) => {
      const me = st.schools.find((x) => x.isUser)!.players.find((x) => x.id === p.id)
      if (me) me.talentFocus = id
    }, 'talent_training')

  return (
    <section className="card stack">
      <div className="spread">
        <h2 className="h2">숨은 재능</h2>
        <Chip tone="plain">관찰 포인트 {s.observation.points}</Chip>
      </div>

      {view.leads.length === 0 && (
        <p className="p faint">{view.observed > 0 ? '아직 눈에 띄는 점은 없다.' : '아직 자세히 본 적이 없다. 재능이 있는지는 지켜봐야 안다.'}</p>
      )}
      {view.nothingSeen && <p className="p faint">여러 번 봤지만 특별한 점은 아직 보이지 않는다.</p>}
      {view.leads.map((l, i) => (
        <div key={i} className="talent-lead stack" style={{ gap: 6, opacity: l.closed ? 0.6 : 1 }}>
          <div className="hstack" style={{ flexWrap: 'wrap' }}>
            <Chip tone={l.stage >= 3 ? 'primary' : l.closed ? 'plain' : 'warn'}>{l.stageLabel}</Chip>
            <b>{l.title}</b>
          </div>
          {l.effect && <p className="p muted">{l.effect}</p>}
          {l.toNext !== null && (
            <div className="meter" role="img" aria-label={`다음 단계까지 ${Math.round(l.toNext * 100)}%`}>
              <span style={{ width: `${Math.round(l.toNext * 100)}%` }} />
            </div>
          )}
          {l.notes.slice(-2).map((n, k) => <p key={k} className="scene">{n}</p>)}
        </div>
      ))}

      <div className="toggle-chips">
        {KINDS.map((k) => (
          <button key={k} type="button" className="btn-small" disabled={!canObserve(s.observation, p.id, k)}
            onClick={() => (k === 'positionTest' ? setTesting(true) : look(k))} title={KIND_HELP[k]}>
            {OBSERVATION_LABEL[k]} · {OBSERVATION_COST[k]}
          </button>
        ))}
      </div>
      <p className="p faint">관찰 포인트는 매달 새로 채워진다. 같은 방법으로 자주 보면 새로 보이는 것이 줄어든다. 공식전에 뛰면 저절로 관찰된다.</p>
      {result.length > 0 && <div className="callout p">{result.map((r, i) => <span key={i}>{r}</span>)}</div>}

      {facts.length > 0 && (
        <div className="stack" style={{ gap: 6 }}>
          <span className="faint">관찰 기록</span>
          {facts.slice(-3).reverse().map((f, i) => <p key={i} className="scene">{f}</p>)}
        </div>
      )}

      {own && discovered.length > 0 && (
        <div className="stack" style={{ gap: 8 }}>
          <span className="faint">특화 훈련 (켜 두면 그 능력치 1.5배, 관련 능력치 1.0배, 나머지 0.85배로 큰다. 훈련 방향 대신 쓰고, 클 수 있는 끝은 그대로다)</span>
          {discovered.map((l) => {
            const id = l.talentId!
            const block = trainingBlock(s.discovery, p, id)
            const on = p.talentFocus === id
            const m = masteryProgress(s.discovery, p, id)
            return (
              <div key={id} className="stack" style={{ gap: 4 }}>
                <div className="spread">
                  <span><b>{l.title}</b> <span className="faint">{m.level}단계</span></span>
                  <button type="button" className={`btn-small ${on ? 'btn-small--on' : ''}`} aria-pressed={on} disabled={!!block && !on}
                    onClick={() => setTraining(on ? null : id)}>
                    {on ? `${TRAINING_NAME[id]} 중 · 끄기` : TRAINING_NAME[id]}
                  </button>
                </div>
                <p className="p faint">
                  {m.level >= 3 ? '끝까지 키웠다.' : m.waitingProof ? '다음 단계는 공식전에서 실전 검증을 받아야 열린다.' : `다음 단계까지 ${m.months}/${m.need}개월.`}
                  {block && !on ? ` ${block}.` : ''}
                </p>
              </div>
            )
          })}
        </div>
      )}

      {testing && (
        <Sheet title={`${p.name}, 어느 자리에 세워 볼까`} onClose={() => setTesting(false)}>
          <div className="pos-grid">
            {ALL_POSITIONS.filter((pos) => pos !== p.position).map((pos) => (
              <button key={pos} type="button" className="pos-cell" onClick={() => look('positionTest', pos)}>
                <span className="pos-cell__label">{POSITION_LABEL[pos]}</span>
              </button>
            ))}
          </div>
          <p className="p faint">테스트만 하고 포지션은 바뀌지 않는다. 포지션별 잠재력도 함께 보인다.</p>
        </Sheet>
      )}
    </section>
  )
}
