import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/base.css'
import App from './App.tsx'
import { startAnalytics } from './analytics/index.ts'

startAnalytics()

// The balance check runs from the console (engine/simulate.ts). Loaded when called; it never touches the save.
const simulate = () => import('./engine/simulate.ts')
type Simulate = Awaited<ReturnType<typeof simulate>>
Object.assign(window, {
  simulateSeason: async (...o: Parameters<Simulate['simulateSeason']>) => (await simulate()).simulateSeason(...o),
  simulateTable: async (...o: Parameters<Simulate['simulateTable']>) => (await simulate()).simulateTable(...o),
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
