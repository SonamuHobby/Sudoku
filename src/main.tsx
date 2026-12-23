import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'
import './styles/tokens.css'
import './styles/base.css'
import './styles/home.css'
import './styles/result.css'
import './styles/settings.css'
import './styles/play.css'
import './styles/board.css'
import './styles/effects.css'
import './styles/close-guard.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { prepareOffline } from './platform/offline.ts'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
prepareOffline()
