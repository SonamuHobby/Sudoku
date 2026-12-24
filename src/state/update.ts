import { isDesktop } from '../platform/desktop.ts'
import { saved } from '../platform/index.ts'
import { updater } from '../platform/updater.ts'
import { createUpdate, type UpdateMemo } from './createUpdate.ts'
import { useNav } from './nav.ts'
import { useGameStore } from './stores.ts'
import { lastSync } from './sync.ts'

const KEY = 'update'
const EMPTY: UpdateMemo = { auto: true, version: null }

const { store, closing } = createUpdate({
  updater,
  memory: {
    read() {
      try {
        return { ...EMPTY, ...(JSON.parse(localStorage.getItem(KEY) ?? 'null') as UpdateMemo | null) }
      } catch {
        return EMPTY
      }
    },
    write(memo) {
      try {
        localStorage.setItem(KEY, JSON.stringify(memo))
      } catch {
        // 다음에 켤 때 처음 상태로 돌아갈 뿐이다.
      }
    },
  },
  async save() {
    // 마지막 입력 뒤에 흐른 시간도 남긴다.
    useGameStore.getState().heartbeat()
    if (!(await saved())) return false
    await lastSync()?.catch(() => undefined)
    return true
  },
  now: Date.now,
})

export const useUpdate = store

/** 때가 되었는지 보는 간격. 절전에서 깨어난 뒤에도 늦지 않게 확인한다 */
const LOOK_MS = 30 * 60_000
/** 설치 프로그램을 띄우지 못하고 멈춰도 창은 닫혀야 한다 */
const INSTALL_MS = 15_000

let started = false
/** 첫 화면이 나온 뒤에 부른다. 여러 번 불러도 한 번만 시작한다. */
export function startUpdate(): void {
  if (started || !isDesktop()) return
  started = true
  const { start, tick, acknowledge } = store.getState()
  void start().catch(() => undefined)
  setInterval(() => void tick(), LOOK_MS)
  // 업데이트했다는 안내는 첫 화면을 떠나면 다시 나오지 않는다.
  useNav.subscribe(acknowledge)
  useGameStore.subscribe(({ info }) => info && acknowledge())
}

/** 창을 닫기 전에 설치할 것이 있으면 그 일을, 없으면 null을 돌려준다. */
export function lastUpdate(): (() => Promise<unknown>) | null {
  const install = closing()
  return (
    install &&
    (() => Promise.race([install(), new Promise(resolve => setTimeout(resolve, INSTALL_MS))]))
  )
}
