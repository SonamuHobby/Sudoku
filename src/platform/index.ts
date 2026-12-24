import { useGameStore } from '../state/stores.ts'
import { lastUpdate } from '../state/update.ts'
import { isDesktop } from './desktop.ts'

export { isDesktop }

/** 저장이 이보다 오래 걸리면 기다리지 않고 묻는다. 닫기 단추가 먹지 않는 것처럼 보이지 않게 한다. */
const PATIENCE_MS = 4_000

/** 저장하지 못해 멈춘 닫기 요청 */
export interface BlockedClose {
  /** 다시 저장해 보고 되면 닫는다. 안 되면 false */
  retry(): Promise<boolean>
  /** 저장하지 않고 닫는다 */
  discard(): Promise<void>
}

/** 마지막 저장이 끝났으면 true. 다른 창에서 이어 푼 판은 여기서 저장할 것이 없으므로 닫아도 된다. */
export async function saved(): Promise<boolean> {
  const late = new Promise<'late'>(resolve => setTimeout(resolve, PATIENCE_MS, 'late'))
  try {
    const status = await Promise.race([useGameStore.getState().settle(), late])
    return status === 'saved' || status === 'conflict'
  } catch {
    // 여기서 오류가 새어 나가면 창을 닫을 방법이 없어진다.
    return false
  }
}

/**
 * Windows 창을 닫을 때 저장이 끝나기를 기다렸다가 닫는다. 저장하지 못하면 닫지 않고 handler를 부른다.
 * last는 닫기 직전에 할 일이 있으면 그 일을 돌려준다. 그 일이 끝나면 받아 둔 새 버전을 설치한다. 그동안 창은 숨긴다.
 * 돌려준 함수를 부르면 더 듣지 않는다. 웹에서는 아무 일도 하지 않는다.
 */
export async function onCloseRequest(
  handler: (blocked: BlockedClose) => void,
  last: () => Promise<unknown> | null = () => null,
): Promise<() => void> {
  if (!isDesktop()) return () => undefined
  // 웹에서는 쓰지 않는 코드라 처음부터 싣지 않는다.
  const { getCurrentWindow } = await import('@tauri-apps/api/window')
  const appWindow = getCurrentWindow()
  const finish = async (): Promise<void> => {
    const work = last()
    const install = lastUpdate()
    if (!work && !install) return
    // 숨기지 못하거나 마지막 일이 실패해도 창은 닫혀야 한다.
    await appWindow.hide().catch(() => undefined)
    await work?.catch(() => undefined)
    // 설치를 시작하면 앱이 여기서 끝난다.
    await install?.().catch(() => undefined)
  }
  const blocked: BlockedClose = {
    async retry() {
      useGameStore.getState().retrySave()
      const done = await saved()
      if (done) {
        await finish()
        await appWindow.destroy()
      }
      return done
    },
    // 저장하지 못한 것이 있으므로 새 버전도 설치하지 않는다.
    discard: () => appWindow.destroy(),
  }
  // 막지 않으면 Tauri가 이 함수가 끝난 뒤 창을 닫는다.
  return appWindow.onCloseRequested(async event => {
    // 마지막 입력 뒤에 흐른 시간도 남긴다.
    useGameStore.getState().heartbeat()
    if (await saved()) return finish()
    event.preventDefault()
    handler(blocked)
  })
}
