import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'
import './styles/tokens.css'
import './styles/base.css'
import './styles/home.css'
import './styles/result.css'
import './styles/settings.css'
import './styles/update.css'
import './styles/play.css'
import './styles/board.css'
import './styles/effects.css'
import './styles/close-guard.css'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { loadLanguage } from './i18n/index.ts'
import { preferredLanguage } from './i18n/language.ts'
import { prepareOffline } from './platform/offline.ts'
import { dressPage } from './platform/page.ts'

// 문구를 담은 상수가 많아, 언어를 정한 뒤에 화면을 불러온다. 받지 못하면 한국어로 연다.
await loadLanguage(preferredLanguage()).catch(() => undefined)
dressPage()
const { App } = await import('./App.tsx')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
prepareOffline()
