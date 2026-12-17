# 야구부 감독 게임 (가제)

전국 꼴찌 고교 야구부를 3년 안에 우승시키는 모바일 육성 시뮬레이션. 설계와 규칙은 `CLAUDE.md`, 진행 현황은 `HANDOFF.md`.

```bash
npm install
npm run dev     # 개발 서버
npm test        # 엔진 단위 테스트 (Vitest)
npm run build   # 타입 검사 + 빌드
npm run lint
```

- `src/engine/` — 게임 로직 (순수 TypeScript, React import 금지)
- `src/ui/` — 화면
- `src/analytics/` — 익명 이벤트 기록 (CLAUDE.md §14). `.env.example`을 `.env.local`로 복사해 Supabase 값을 넣으면 전송, 비우면 아무것도 보내지 않는다
- `supabase/` — `events` 테이블 마이그레이션, 지표 쿼리
- `src/styles/` — 디자인 토큰, 폰트
- `public/fonts/` — Paperlogy woff2 (self-host)
