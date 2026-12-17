# 진행 인수인계 노트

> 작성 2026-12-17 · 개정 2026-12-17 (고도화 1~3단계) · 브랜치 `claude/adoring-hawking-cb4uyn`
> 설계와 규칙은 `CLAUDE.md`, 이 문서는 **지금까지 무엇을 했고 어디까지 왔는지**만 적는다.

## 1. 한눈에 보기

| 단계 (CLAUDE.md §13) | 상태 | 커밋 |
|---|---|---|
| 0. 기획 검토, 설계 보완 7건 | 완료 | `76d742c` |
| 1. Vite + React + TS, 폰트, 디자인 토큰 | 완료 | `2648ba5` |
| 2. 엔진: 난수, 상수, 선수 생성, 적성 | 완료 | `9c73fdf` |
| 3. 성장 공식 + §5 표 테스트 | 완료 | `9c73fdf` |
| 4. 팀 전력 + 타석 시뮬 + §6 테스트 | 완료 | `5062d8d` |
| 5. 학교, 대회, 드래프트, 단서, 월 진행 | 완료 | `5ace6e3` |
| 5+. v0.1 난이도 조정 (§12-7) | 완료 | `02f681a` ~ `fdc10c9` |
| 6. 지표 측정 (analytics) | 코드 완료, Supabase 연결 전 | `d0a6f22` |
| 7. 화면 | v0.1 완료 | `75f7755` |
| 8. 저장 / 배포 | 저장 완료, **배포 전** | — |
| 고도화 1. 숨은 재능 + 발견 단계 | 완료 (설계 2판: 조건부 효과) | `bd3cd38`, `e9b03ce` |
| 고도화 2. 관찰 경제 + 단서 + 화면 | 완료 | `a6733fb` 외 |
| 고도화 3. 특화 훈련 + 숙련도 | 완료 | `21d593d` 외 |
| 고도화 4~7 (성격, 진로, 작전, 시설·라이벌) | 아직 | CLAUDE.md §15.7 |

- 고도화 뒤 테스트 126개 (1개는 밸런스 시뮬이라 평소 건너뜀), build·lint 문제없음. 브라우저에서 관찰·두 번 누르기 방지 확인.
- 고도화 전 기록: 테스트 92개 통과, `npm run build`·`npm run lint` 문제없음.
- 브라우저(Playwright, 390×844)에서 로비 → 3년 끝까지 실제로 클릭해 확인. 콘솔 에러 없음, 한 판 약 7.5초(자동 클릭 기준), 새로고침 후 이어하기 정상.

## 2. 실행 방법

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # Vitest (엔진 + analytics)
npm run build    # 타입 검사 + 빌드 (dist/)
npm run lint     # oxlint
```
지표 전송을 켜려면 `.env.example`을 `.env.local`로 복사해 Supabase 값을 넣는다. 비우면 아무것도 보내지 않는다(개발 빌드는 콘솔에만 찍힘).

## 3. 코드 지도 (실제 구조)

CLAUDE.md §3의 권장 구조와 조금 다르다. `roster.ts` 대신 `school.ts`에 명단·학교·라인업이 모여 있다.

```
src/
  engine/                 순수 TS, React·analytics import 금지 (boundary.test.ts가 확인)
    constants.ts          모든 계수 + 화면용 라벨(POSITION_LABEL, STAT_LABEL). 밸런스 조정은 여기서만
    rng.ts                mulberry32, deriveSeed, kstDateSeed, shuffle
    types.ts              Player, StatValue, Lineup …
    player.ts             등급, 포지션 종합·잠재력, 적성, 실현율, generatePlayer
    growth.ts             월간 성장, 전향·적응, recommendedFocus(추천 훈련)
    strength.ts           팀 전력
    game.ts               타석 시뮬, 경기, 하이라이트
    school.ts             기존 부원, 신입생 후보(dailyCandidates / laterCandidates, 명성), AI 학교 생성, 자동 라인업
    tournament.ts         주말리그, 예선, 본선, 가을 대회, 노출 점수
    draft.ts              드래프트 점수·지명, 못 큰 이유, draftStory(카드 4줄)
    clues.ts              일상 장면 문구 20개(임시)와 생성
    calendar.ts           월 계산
    season.ts             GameState, newGame, advanceMonth(턴 가드), chooseFreshmen, 전학, observePlayer
    talent.ts             숨은 재능 8종: 생성(id 시드), 조건부 경기 효과, AI가 아는 재능(aiKnows)
    discovery.ts          발견 단계(진실과 분리), talentView = 화면이 재능을 보는 유일한 창
    observation.ts        관찰 포인트, 훈련 관찰·집중 분석·포지션 테스트, 경기 증거, 실전 검증
    mastery.ts            특화 훈련, 숙련도 Lv1~3
    balance.sim.test.ts   재능 밸런스 시뮬 (평소 skip, RUN = true로 실행)
    fixtures.ts           테스트용 선수
  analytics/              events.ts(이벤트 목록) · track.ts(전송) · fromReport.ts(월 보고서 → 결과 이벤트) · index.ts
  ui/
    game.tsx              저장·진행 provider (자동 저장, 반올림 사본으로 이어서 플레이)
    gameContext.ts        useGame / useRun
    nav.tsx               탭 + 전체 화면 페이지 스택
    storage.ts            localStorage (bm.save, bm.hall)
    format.ts             등급 표시, 잠금 포지션, 조사(을/를)
    shareImage.ts         드래프트 카드 PNG (canvas)
    screens/              Lobby, Office, Freshmen, Roster, PlayerCard(+TalentCard), Scout, Records, DraftCard
    components/           Icon(선 아이콘), common(TopBar, GradePair, StatBar, Sheet …)
  styles/                 tokens.css, base.css, app.css, fonts.css
supabase/
  migrations/0001_events.sql   events 테이블 + RLS (anon은 insert만)
  metrics.sql                  DAU, 배포 게이트, 첫 시즌 완료율, 이탈 곡선 쿼리
public/fonts/             Paperlogy woff2 5종
```

## 4. 사용자와 정한 것 (결정 기록)

| 날짜 | 결정 | 반영 위치 |
|---|---|---|
| 12-16 | 설계 보완 7건 전부 반영 (적성, 실현율 공식 하나로, 드래프트 전국 순위, 지표, 3학년 9월 이탈, 시작 명단, 팀 전력) | CLAUDE.md §4~§8, §14, 부록 A |
| 12-16 | 출시를 v0.1(12월 말) / v0.2로 나눔 | §2 |
| 12-16 | 난이도: **신입생 후보 12명 중 7명 선택 + 상위권 전력 하향** | §4.7, §7.3 |
| 12-16 | 난이도 추가: **추천 훈련 + 명성**(지난 시즌 순위 → 다음 해 후보 수준) | §4.7, §5 |
| 12-16 | 난이도 추가: **간단한 전학을 v0.1로 앞당김** (1·8월, 원석 1 + 미끼 2, 3개월 출전 정지) | §2, §7.4 |
| 12-16 | 난이도는 여기서 멈추고 첫 배포 데이터(`tournament_end`)로 다시 판단 | §12-7 |
| 12-17 | 고도화 지시서: 잠재력은 보이고, **숨은 재능**은 관찰로 발견. 재능은 능력치 보너스가 아니라 기용을 바꾸는 조건부 효과 | §15 |
| 12-17 | AI 학교도 재능을 쓴다 (2·3학년 재능은 안다), 특화 훈련은 감독만 | §15.3 |
| 12-17 | 보유율은 시뮬레이션으로 23% 확정, 관찰 포인트 경제·가짜 단서 제한 | §15.4, §15.6 |
| 12-17 | 1~3단계 + 마무리·대타·연투 피로까지 v0.1. 4~7단계는 다음 | §15.7 |

## 5. 현재 밸런스 (60개 시드 측정, 부록 B-4)

| 운영 | 3년차 8월 전력 | 3년차 본선 진출 | 우승 |
|---|---|---|---|
| 대충 (현재 실력순 선택, 미끼 전학) | 51.5 | 12% | 0% |
| 잘 키움 (잠재력순 + 전향 + 추천 훈련 + 원석 전학) | 60.4 | 40% | 7% |
| 목표 | | 50% | 10~20% |

- 같은 시점 명문 평균 60.8. 1년차 주말리그 탈락 목표는 유지된다.
- 측정 봇은 에이스 지정·주전 고정을 쓰지 않았다. 실제 유저는 조금 더 잘할 수 있다.

- 고도화 뒤 (시드 60, §15.6): 잘 관찰 본선 30%·우승 7%, 대충 12%·2%. 같은 봇이 재능 없이 25%. 봇이 B-4와 달라 숫자 차이가 난다.

## 6. 화면 점검에서 고친 것

- **"다음 달로" 두 번 누르면 두 달이 지나갔다** (고도화 중 발견): 엔진 `advanceMonth(state, expectedMonthIndex)` + 화면 600ms 잠금.
- **숨은 재능이 문구로 새던 것**: "눈에 띄는 점은 없었다"가 증거가 전혀 없을 때만 나와서, 안 나오면 재능이 있다는 뜻이 됐다 → 단계가 안 바뀌면 항상 같은 문구.
- 선수 카드에서 돌아오면 선수단이 라인업 탭으로 돌아가던 것 → 마지막 탭 기억.

- **전학 후보에 고민거리가 없었다**: 원석이 지금 실력도 제일 좋았다. → 원석은 덜 자란 쪽에서, 미끼는 원석보다 지금 3 이상 잘하는 선수로. (대충 운영의 전학 효과 +2.8 → +0.7)
- 드래프트 카드 날짜: 기존 부원·전학생에게 "12/16 신입생"이 붙던 것 → "12/16 부임 · N년차 드래프트".
- 저장 크기: 원본 약 1.8MB → 소수 4자리 반올림. 반올림한 사본을 그대로 이어서 플레이해서 새로고침으로 결과를 다시 뽑을 수 없다.

## 7. 아직 정하지 않은 것 (사용자 결정 필요)

1. **게임 이름** — 후보를 드렸고 답을 기다리는 중. 추천은 **떡잎**("될성부른 나무는 떡잎부터"). 그 밖에 원석, 눈썰미, 될놈. "야구부 ○○"는 카이로소프트 '야구부 스토리'와 겹쳐서 피함. 정해지면 `index.html` 제목, 로비(`Lobby.tsx`), 공유 이미지(`shareImage.ts`), CLAUDE.md를 한 번에 바꾼다. 정식 출시 전 상표(KIPRIS) 확인 필요.
2. **배포처** — GitHub Pages 또는 Vercel.
3. 학교 이름 64개 (지금은 `서울1고` 같은 자리표시) — §12-2
4. 일상 장면 문구 20개 (지금은 임시, `clues.ts`) — §12-3
5. 첫 5분 경험 / 튜토리얼 방식 — §12-1 (지금은 "현재 F·잠재력 A" 1명 보장만)

## 8. 배포 전에 남은 일

- [ ] 게임 이름 반영
- [ ] Supabase 프로젝트에서 `supabase/migrations/0001_events.sql` 실행, 배포 환경에 `VITE_SUPABASE_URL`·`VITE_SUPABASE_ANON_KEY` 설정 (사용자 작업)
- [ ] 배포 설정 (Pages면 `vite.config.ts`의 `base` 경로 필요)
- [ ] 실제 휴대폰 확인: iOS Safari·Android Chrome에서 저장 용량, 공유 시트(이미지 공유), 폰트 로딩
- [ ] Paperlogy 라이선스 확인 — 원본 저장소에 라이선스 파일이 없었다 (눈누 배포 조건 확인 필요)
- [ ] 배포 후 `supabase/metrics.sql`로 첫날 데이터 확인 (이벤트가 실제로 들어오는지)

## 9. 알려진 한계

- "다음 대회까지 넘기기"는 다음 달이 대회 달이면 한 달만 넘어간다 (4월 → 5월). 규칙대로지만 체감상 "한 달 넘기기"와 같을 수 있다.
- 라인업 주전은 자동(현재 종합 순)이고, 바꾸려면 선수 카드에서 "주전 고정"을 해야 한다. 드래그는 v0.2.
- 투타겸업, 4번 타자 효과, 에이스 체력, 각성·부상, 감독 메모는 v0.2 (엔진에 자리만 있음).
- 광고 버튼(잠긴 포지션, 상대 전력 분석, 전학 후보 다른 포지션)은 누르면 바로 열리고 `ad_button_click`만 기록한다.
- 명예의 전당은 이 기기 안에만 (최근 20판).
