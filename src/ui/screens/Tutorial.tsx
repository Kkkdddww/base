// The first 3 minutes (v2.3 §3.1), once per device: a card blinks, a card shakes, one at-bat to decide,
// the first win, the first memo. It can't be lost. Its lines are the design doc's own.

import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { track } from '../../analytics/index.ts'
import { CURRENT_GRADE_MIN, LEADS, POSITION_LABEL, TUTORIAL } from '../../engine/constants.ts'
import { leadPlayerId, makeLeads } from '../../engine/leads.ts'
import { MEMO_LABEL } from '../../engine/memo.ts'
import { currentGrade, overallAt } from '../../engine/player.ts'
import { situationText, steps, type ShowdownView, type Situation, type Step, type Tactic } from '../../engine/showdown.ts'
import { Avatar, Chip, EyeGauge, FlipCard } from '../components/common.tsx'
import { useGame } from '../gameContext.ts'
import { finishTutorial } from '../storage.ts'
import { Broadcast, Scoreboard, ShowdownPanel } from './Showdown.tsx'

type Beat = 'lastYear' | 'principal' | 'cards' | 'position' | 'practice' | 'ninth' | 'relay'

const at = (inning: number, half: Situation['half'], outs: number, on: string, us: number, them: number): Situation =>
  ({ inning, half, outs, bases: [on.includes('1'), on.includes('2'), on.includes('3')], us, them })
const LAST_YEAR = at(9, 'home', 2, '123', 0, 3)
const FIRST_INNING = at(1, 'away', 0, '', 0, 0)
const NINTH = at(9, 'home', 2, '2', 0, 1)
const PRACTICE = { title: '연습경기', opponent: '상대' }

/** Twenty cards in the hand, mostly C–E; 송태오's is the one that blinks. */
const FAN = 'DECDEDBDEFCDEDCEDEFD'
const FAN_BLINK = 10
/** Where the player may try him. 포수 is the find; the others answer honestly and cost nothing. */
const TRY = ['C', '1B', 'SS', 'P'] as const

const NINTH_VIEW: ShowdownView = {
  side: 'attack', ...PRACTICE, at: NINTH,
  cards: [
    { role: '상대 투수', tags: '구위 B · 제구 C · 체력 ↓' },
    { role: '타자', name: LEADS.baek.name, tags: 'C+ · 끈기' },
    { role: '주자 2루', name: LEADS.nam.name, tags: '주루 A' },
  ],
  hint: '1루수 발이 느리다 (수비 D)',
  options: [{ tactic: 'swing', mark: 'even' }, { tactic: 'bunt', mark: 'good' }, { tactic: 'steal', mark: 'even' }],
}

const WON: Situation = { ...at(9, 'home', 2, '', 2, 1), over: true, lit: true }
/** Every road ends 2 : 1; the choice only changes the story. */
const RELAY: Record<'swing' | 'bunt' | 'steal', Step[]> = {
  bunt: steps(
    situationText(NINTH), '기습 번트! 공이 투수 앞으로 흐른다', '잡아서 1루로 — 송구가 높다!', ['2루 주자 홈인! 1 : 1', at(9, 'home', 2, '2', 1, 1)],
    ['뒤이어 적시타, 2 : 1. 덕아웃이 쏟아져 나왔다. 끝내기!', WON],
  ),
  steal: steps(
    situationText(NINTH), '스타트!', ['3루 도루 성공', at(9, 'home', 2, '3', 0, 1)], ['좌전 적시타, 1 : 1', at(9, 'home', 2, '1', 1, 1)],
    ['연속 안타, 2 : 1. 뒤집었다!', WON],
  ),
  swing: steps(
    situationText(NINTH), '정면 승부!', '우중간을 가르는 타구', ['2루타, 1 : 1', at(9, 'home', 2, '2', 1, 1)],
    ['후속 적시타, 2 : 1. 끝냈다!', WON],
  ),
}

export function Tutorial({ onDone }: { onDone: () => void }) {
  const g = useGame()
  const [beat, setBeat] = useState<Beat>('lastYear')
  const [startedAt] = useState(() => Date.now())
  const [leads] = useState(makeLeads)
  const song = leads.find((p) => p.id === leadPlayerId('song'))!
  const baek = leads.find((p) => p.id === leadPlayerId('baek'))!
  const [tried, setTried] = useState<string[]>([])
  const [trusted, setTrusted] = useState(true)
  const [choice, setChoice] = useState<Tactic | 'auto'>('auto')
  const [tagged, setTagged] = useState(false)
  const seconds = () => Math.round((Date.now() - startedAt) / 1000)

  useEffect(() => { track('tutorial_start', {}) }, [])
  useEffect(() => { window.scrollTo(0, 0) }, [beat])

  if (beat === 'lastYear') {
    return (
      <Scene foot={<button type="button" className="btn-primary" onClick={() => setBeat('principal')}>첫 출근</button>}>
        <span className="tuto__brand">떡잎 · 고교야구 감독</span>
        <Scoreboard title="지난해 마지막 경기" opponent="상대" at={LAST_YEAR} />
        <p className="tuto__line">전국 64개 학교 중 64위. 올해도 여기서 끝나려는 참이었다.</p>
      </Scene>
    )
  }
  if (beat === 'principal') {
    return (
      <Scene foot={<button key="next" type="button" className="btn-primary" autoFocus onClick={() => setBeat('cards')}>선수단 소집</button>}>
        <section className="card stack-lg">
          <div className="who">
            <span className="avatar" style={{ width: 56, height: 56, fontSize: 22 }} aria-hidden>교</span>
            <h2 className="who__name">교장</h2>
          </div>
          <p className="tuto__line">“1년 안에 성적을 내시오. 못 내면 야구부는 폐부입니다.”</p>
        </section>
      </Scene>
    )
  }
  if (beat === 'cards') {
    const turn = (i: number) => ({ '--i': i - (FAN.length - 1) / 2 }) as CSSProperties
    return (
      <Scene foot={<button key="test" type="button" className="btn-primary" autoFocus onClick={() => setBeat('position')}>포지션 테스트</button>}>
        <div className="fan">
          {[...FAN].map((grade, i) => (i === FAN_BLINK
            ? <button key={i} type="button" className="fan__card fan__card--on blink" style={turn(i)} aria-label="깜빡이는 송태오의 카드" onClick={() => setBeat('position')}>{grade}</button>
            : <span key={i} className="fan__card" style={turn(i)} aria-hidden>{grade}</span>))}
        </div>
        <div className="who">
          <Avatar p={song} size={56} />
          <div>
            <h2 className="who__name">{song.name}</h2>
            <p className="p muted">{song.schoolYear}학년 · 외야수 C</p>
          </div>
        </div>
        <p className="tuto__line">카드가 깜빡이면 뭔가 숨어 있다는 뜻.</p>
      </Scene>
    )
  }
  if (beat === 'position') {
    const found = tried.includes('C')
    const test = (pos: (typeof TRY)[number]) => {
      setTried((xs) => [...xs, pos])
      if (pos === 'C') track('tutorial_discover', { player: song.id, from: 'C', to: 'A' })
    }
    return (
      <Scene foot={found
        ? <button key="next" type="button" className="btn-primary" autoFocus onClick={() => setBeat('practice')}>연습경기로</button>
        : (
          <div className="choice--two">
            {TRY.map((pos) => {
              const grade = currentGrade(overallAt(song, pos))
              const seen = tried.includes(pos)
              return (
                <button key={pos} type="button" className={`choice ${pos === 'C' ? 'blink' : ''}`} disabled={seen} onClick={() => test(pos)}>
                  {POSITION_LABEL[pos]}
                  {seen && <small>{grade} · {CURRENT_GRADE_MIN[grade] < CURRENT_GRADE_MIN.C ? '하락' : '변화 없음'}</small>}
                </button>
              )
            })}
          </div>
        )}>
        <div style={{ display: 'grid', justifyItems: 'center' }}>
          <FlipCard name={song.name} front={{ label: '외야수', grade: 'C' }} back={{ label: '포수', grade: 'A' }} gold turned={found} />
        </div>
        <p className="tuto__line" style={{ textAlign: 'center' }} role="status">{found ? '첫 발견! 숨은 재능을 찾았습니다.' : '어느 자리에 세워 볼까요?'}</p>
      </Scene>
    )
  }
  if (beat === 'practice') {
    const decide = (trust: boolean) => {
      track('tutorial_choice', { choice: trust ? 'trust' : 'captain' })
      setTrusted(trust)
      setBeat('ninth')
    }
    return (
      <Scene foot={
        <div className="stack">
          <button type="button" className="choice" onClick={() => decide(true)}>계속 믿는다</button>
          <button type="button" className="choice" onClick={() => decide(false)}>주장에게 사인을 맞춘다</button>
        </div>
      }>
        <Scoreboard {...PRACTICE} at={FIRST_INNING} />
        <p className="p">백도현이 던지고, 송태오가 마스크를 썼다. 첫 공이 뒤로 빠진다. 패스볼.</p>
        <div className="shake" style={{ display: 'grid', justifyItems: 'center' }}>
          <div className="shake-card" aria-label="송태오 포수, A에서 B로 흔들림" role="img">
            <span className="flip__label">포수 · 송태오</span>
            <span className="flip__grade shaken"><span className="shaken__from">A</span><span className="shaken__to">B</span></span>
            <Chip tone="warn">A → B 흔들림</Chip>
          </div>
        </div>
        <p className="tuto__line">카드는 컨디션과 멘탈로 흔들립니다. 등급이 전부가 아닙니다.</p>
      </Scene>
    )
  }
  if (beat === 'ninth') {
    return (
      <main className="app app--bare stack-lg">
        <p className="p muted">
          {trusted ? '송태오는 그 뒤로 공을 놓치지 않았다.' : '백도현과 사인을 맞추자 공이 빠지지 않았다.'} 한 점 뒤진 채 9회말.
        </p>
        <ShowdownPanel view={NINTH_VIEW} onChoose={({ tactic }) => { track('tutorial_choice', { choice: tactic }); setChoice(tactic); setBeat('relay') }} />
      </main>
    )
  }

  const road = choice === 'swing' || choice === 'steal' ? choice : 'bunt'
  return (
    <main className="app app--bare stack-lg">
      <Broadcast {...PRACTICE} at={NINTH} lines={RELAY[road]}>
        <FirstWin onShow={() => track('tutorial_win', { choice, seconds: seconds() })} />
        <section className="card stack">
          <h2 className="h2">감독 메모</h2>
          <div className="spread">
            <span className="row__who">
              <Avatar p={baek} />
              <span className="row__main">
                <span className="row__name">{baek.name}</span>
                <span className="row__sub">주장 · 투수 C+</span>
              </span>
            </span>
            {tagged
              ? <Chip tone="warn">{MEMO_LABEL.awaken}</Chip>
              : <button type="button" className="btn-small blink" onClick={() => setTagged(true)}>{MEMO_LABEL.awaken}</button>}
          </div>
          <p className="p muted">적중하면 알려줍니다. 2개월 안에 이 선수가 각성하면 ‘직감 적중’.</p>
        </section>
        {tagged && (
          <>
            <p className="p" style={{ textAlign: 'center' }}>3월이 끝났습니다. 다음 달: 주말리그 개막.</p>
            <button type="button" className="btn-primary" autoFocus onClick={() => {
              track('tutorial_complete', { seconds: seconds() })
              finishTutorial()
              onDone()
              g.start(true)
            }}>4월로</button>
          </>
        )}
      </Broadcast>
    </main>
  )
}

/** One beat: the scene in the middle, its button at the bottom. */
function Scene({ children, foot }: { children: ReactNode; foot: ReactNode }) {
  return (
    <main className="app app--bare tuto">
      <div className="tuto__body">{children}</div>
      <div>{foot}</div>
    </main>
  )
}

function FirstWin({ onShow }: { onShow: () => void }) {
  // Once, when the banner appears.
  // eslint-disable-next-line react/exhaustive-deps
  useEffect(onShow, [])
  return (
    <div className="stack">
      <h2 className="win">감독 첫 승!</h2>
      <div className="rewards">
        <span>명예점수 +{TUTORIAL.honor}</span>
        <span><EyeGauge n={TUTORIAL.eye} /> 눈 게이지 +{TUTORIAL.eye}</span>
      </div>
    </div>
  )
}
