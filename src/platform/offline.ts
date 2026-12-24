import { create } from 'zustand'
import { isDesktop } from './desktop.ts'

const SETTLE_MS = 1_000

/** 네트워크 없이도 다시 열 수 있는지. Windows 앱은 모든 파일이 실행 파일 안에 있어 처음부터 참이다. */
export const useOffline = create<{ offlineReady: boolean }>()(() => ({
  offlineReady: isDesktop(),
}))

/** 앱을 켤 때 한 번 부른다. 첫 화면을 다 그린 뒤에 나머지 파일을 받기 시작한다. */
export function prepareOffline(): void {
  if (!import.meta.env.PROD || isDesktop() || !('serviceWorker' in navigator)) return
  const register = async (): Promise<void> => {
    // 첫 화면의 글꼴은 화면을 그린 뒤에야 받기 시작하므로, 그 글꼴과 회선을 다투지 않게 기다린다.
    await new Promise(resolve => setTimeout(resolve, SETTLE_MS))
    await document.fonts.ready
    // 저장 공간이나 브라우저 설정 때문에 실패해도 온라인에서는 그대로 쓸 수 있다.
    await navigator.serviceWorker
      .register(`${import.meta.env.BASE_URL}sw.js`)
      .catch(() => undefined)
  }
  if (document.readyState === 'complete') void register()
  else window.addEventListener('load', () => void register(), { once: true })
  // 서비스 워커는 파일을 모두 받아야 설치가 끝나므로, 활성화됐으면 준비가 끝난 것이다.
  void navigator.serviceWorker.ready.then(() => useOffline.setState({ offlineReady: true }))
}
