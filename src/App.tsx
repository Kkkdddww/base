import { useState } from 'react'
import { kstDateSeed } from './engine/rng.ts'

// Placeholder until the screens in CLAUDE.md §2 (v0.1) are built.
export default function App() {
  const [seed] = useState(() => kstDateSeed(new Date()))
  return (
    <main style={{ display: 'grid', gap: 'var(--space-4)' }}>
      <h1 style={{ fontSize: 'var(--fs-title)', fontWeight: 800, margin: 0 }}>야구부 감독 (가제)</h1>
      <section className="card" style={{ display: 'grid', gap: 'var(--space-3)' }}>
        <p style={{ margin: 0, color: 'var(--color-text-sub)' }}>오늘의 신입생 시드</p>
        <p style={{ margin: 0, fontSize: 'var(--fs-display)', fontWeight: 800 }}>{seed}</p>
        <div style={{ display: 'flex', gap: 'var(--space-2)' }}>
          <span className="chip chip--primary">잠재력 A</span>
          <span className="chip chip--warn">각성</span>
          <span className="chip chip--danger">불만</span>
        </div>
      </section>
      <button className="btn-primary" type="button">감독 부임하기</button>
    </main>
  )
}
