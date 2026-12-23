import { type ComponentType, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useState } from 'react'
import { useSound } from './audio/useSound.ts'
import { CloseGuard } from './components/common/CloseGuard.tsx'
import { HomeView } from './components/home/HomeView.tsx'
import { clearDuration } from './components/play/BoardEffects.tsx'
import { PlayView } from './components/play/PlayView.tsx'
import { ResultView } from './components/result/ResultView.tsx'
import { type Screen, useNav } from './state/nav.ts'
import { repository, useGameStore, useSettingsStore } from './state/stores.ts'
import { startSync, useSync } from './state/sync.ts'
import { useReducedMotion } from './state/useReducedMotion.ts'

// 첫 화면과 플레이에 필요 없는 화면은 열 때 받는다.
const RecordsView = lazy(() =>
  import('./components/records/RecordsView.tsx').then(m => ({ default: m.RecordsView })),
)
const ReplayView = lazy(() =>
  import('./components/replay/ReplayView.tsx').then(m => ({ default: m.ReplayView })),
)
const TrailView = lazy(() =>
  import('./components/trail/TrailView.tsx').then(m => ({ default: m.TrailView })),
)
const GuideView = lazy(() =>
  import('./components/guide/GuideView.tsx').then(m => ({ default: m.GuideView })),
)
const PracticeView = lazy(() =>
  import('./components/practice/PracticeView.tsx').then(m => ({ default: m.PracticeView })),
)
const CustomView = lazy(() =>
  import('./components/custom/CustomView.tsx').then(m => ({ default: m.CustomView })),
)

const SCREENS: Record<Exclude<Screen['name'], 'game'>, ComponentType> = {
  records: RecordsView,
  replay: ReplayView,
  trail: TrailView,
  guide: GuideView,
  practice: PracticeView,
  custom: CustomView,
}

type Boot = 'loading' | 'ready' | 'failed'

/** 설정의 원본은 IndexedDB이고, 여기에는 바로 읽을 수 있는 사본만 둔다. 저장이 막혀 있으면 없는 셈 친다. */
const lastTheme = {
  read(): string | null {
    try {
      return localStorage.getItem('theme')
    } catch {
      return null
    }
  },
  write(theme: string): void {
    try {
      localStorage.setItem('theme', theme)
    } catch {
      // 다음에 켤 때 기본 색이 먼저 보일 뿐이다.
    }
  },
}

export function App() {
  const [boot, setBoot] = useState<Boot>('loading')
  const saved = useSettingsStore(state => state.settings.theme)
  // 설정을 읽는 동안에는 지난번 테마를 써서 켤 때 기본 색이 번쩍이지 않게 한다.
  const theme = boot === 'ready' ? saved : (lastTheme.read() ?? saved)
  const screen = useNav(state => state.screen)
  const version = useSync(state => state.version)
  useReducedMotion()
  useSound()
  useLayoutEffect(() => {
    document.body.dataset.theme = theme
    // 스크롤 막대는 html의 색을 쓴다.
    document.documentElement.dataset.theme = theme
    if (boot === 'ready') lastTheme.write(theme)
  }, [theme, boot])

  const start = useCallback(async () => {
    setBoot('loading')
    try {
      await repository.init()
      await useSettingsStore.getState().load()
      await startSync()
      setBoot('ready')
    } catch {
      setBoot('failed')
    }
  }, [])
  useEffect(() => void start(), [start])

  if (boot === 'loading') return <main className="forest" aria-busy="true" />
  if (boot === 'failed') {
    // 저장소를 열지 못한 것을 빈 기록으로 취급하지 않는다.
    return (
      <main className="forest recovery">
        <h1>저장된 기록을 열지 못했습니다</h1>
        <p>
          기록은 그대로 있습니다. 소나무 스도쿠를 연 다른 탭을 닫고 다시 시도해 주세요. 계속 열리지
          않으면 브라우저의 사이트 데이터 저장이 막혀 있는지 확인해 주세요.
        </p>
        <button className="button main" onClick={() => void start()}>
          다시 시도
        </button>
      </main>
    )
  }
  const View = screen.name === 'game' ? GameScreen : SCREENS[screen.name]
  // 다른 PC의 기록이 들어오면 기록을 보여 주는 화면은 처음부터 다시 읽는다.
  const reread = screen.name === 'records' || screen.name === 'trail'
  return (
    <>
      <Suspense fallback={<main className="forest" aria-busy="true" />}>
        <View key={reread ? version : 0} />
      </Suspense>
      <CloseGuard />
    </>
  )
}

/** 열린 판이 있으면 플레이나 완주, 없으면 홈 */
function GameScreen() {
  const open = useGameStore(state => state.info !== null)
  const completed = useGameStore(state => state.phase === 'completed')
  const waving = useVictoryWave()
  if (!open) return <HomeView />
  return completed && !waving ? <ResultView /> : <PlayView />
}

/** 마지막 칸에서 퍼지는 물결이 끝날 때까지 플레이 화면을 남겨 둔다. 저장은 그동안 끝난다. */
function useVictoryWave(): boolean {
  const reduced = useReducedMotion()
  const effect = useGameStore(state => state.effect)
  const finished = useGameStore(state => state.phase === 'finishing' || state.phase === 'completed')
  const [shown, setShown] = useState<typeof effect>(null)
  // 다른 화면에 다녀온 뒤에는 물결을 다시 기다리지 않는다.
  const [seen] = useState(() => (finished ? effect : null))
  const waving = finished && effect?.sound === 'clear' && effect !== shown && effect !== seen
  useEffect(() => {
    if (!waving) return
    const timer = setTimeout(() => setShown(effect), clearDuration(effect!, reduced))
    return () => clearTimeout(timer)
  }, [waving, effect, reduced])
  return waving
}
