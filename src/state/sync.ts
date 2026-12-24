import { t } from '../i18n/index.ts'
import { isDesktop } from '../platform/index.ts'
import { googleDrive } from '../platform/googleDrive.ts'
import { makeBackup } from '../storage/backup.ts'
import type { LoginPreview, MergeReport } from '../storage/syncRecords.ts'
import { createSync, type SyncMemo } from './createSync.ts'
import { repository, useGameStore, useSettingsStore } from './stores.ts'
import { WorkerClient } from './workerClient.ts'

const client = new WorkerClient(
  () => new Worker(new URL('../storage/sync.worker.ts', import.meta.url), { type: 'module' }),
)

const KEY = 'sync'

const { store, touch } = createSync({
  drive: googleDrive,
  records: {
    pack: () => client.call<ArrayBuffer>('pack'),
    preview: files => client.call<LoginPreview>('preview', files),
    merge: (files, openId) => client.call<MergeReport>('merge', files, openId),
  },
  game: {
    async settled() {
      if ((await useGameStore.getState().settle()) === 'failed') {
        // 지금 합치고 다시 읽으면 아직 저장하지 못한 입력을 잃는다.
        throw new Error(t('account.detail.unsaved'))
      }
      const { info, phase } = useGameStore.getState()
      return info && phase !== 'completed' ? info.id : null
    },
    async reload() {
      const { phase, pauseReason, reload } = useGameStore.getState()
      const open = (await reload()) === 'opened'
      if (open && phase === 'paused') useGameStore.getState().pause(pauseReason ?? 'away')
      return open
    },
  },
  memory: {
    read() {
      try {
        return JSON.parse(localStorage.getItem(KEY) ?? 'null') as SyncMemo | null
      } catch {
        return null
      }
    },
    write(memo) {
      try {
        localStorage.setItem(KEY, JSON.stringify(memo))
      } catch {
        // 다음에 켤 때 이미 합친 파일을 한 번 더 읽을 뿐이다.
      }
    },
  },
  async clear() {
    if (!(await useGameStore.getState().leave())) throw new Error(t('account.detail.unsaved'))
    const none = { games: [], events: {}, dailies: [], achievements: [], trail: [], practice: [] }
    await repository.importBackupBundle(
      makeBackup({ ...none, settings: await repository.loadSettings() }, new Date().toISOString()),
    )
  },
  playerName: {
    read: () => useSettingsStore.getState().settings.playerName,
    write: playerName => useSettingsStore.getState().update({ playerName }),
  },
})

export const useSync = store

/** 푸는 동안에도 이만큼 안에 계정에 저장한다. 앱을 켜 둔 채 자리를 떠나도 다른 자리에서 이어진다 */
const SAVE_MS = 30_000
let saving: ReturnType<typeof setTimeout> | undefined
const send = (): void => {
  if (store.getState().pending()) void store.getState().sync()
}
repository.onChange = () => {
  touch()
  saving ??= setTimeout(() => {
    saving = undefined
    send()
  }, SAVE_MS)
}

/** 창을 보고만 있을 때 다른 자리에서 푼 기록을 확인하는 간격 */
const EVERY_MS = 5 * 60_000
/** 완주 화면이나 홈의 움직임이 끝난 뒤에 시작한다 */
const SETTLE_MS = 1_500
const CLOSING_MS = 10_000

const later = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms))

let listening = false
/** 창으로 돌아올 때 합치고, 창을 벗어나거나 판에서 나올 때 쓴다. */
function listen(): void {
  if (listening) return
  listening = true
  const sync = (): void => void store.getState().sync()
  window.addEventListener('focus', sync)
  window.addEventListener('online', sync)
  // 벗어나면서 멈춘 판의 저장이 끝나야 쓸 것이 생긴다.
  window.addEventListener('blur', () => void useGameStore.getState().settle().then(send, send))
  useGameStore.subscribe((now, before) => {
    const left = !now.info && before.info
    if (left || (now.phase === 'completed' && before.phase !== 'completed')) setTimeout(sync, SETTLE_MS)
  })
  // 창을 떠나 있는 동안에는 못 올린 것이 있을 때만 다시 해 본다.
  setInterval(() => (document.hasFocus() ? sync() : send()), EVERY_MS)
}

/** 앱을 켤 때 부른다. 다른 PC의 기록이 바로 보이도록 잠깐만 기다리고, 오래 걸리면 화면을 먼저 연다. */
export async function startSync(patience = 700): Promise<void> {
  if (!isDesktop()) return
  listen()
  await Promise.race([store.getState().start().catch(() => undefined), later(patience)])
}

/** 창을 닫기 전에 쓸 것이 있으면 그 일을, 없으면 null을 돌려준다. */
export function lastSync(): Promise<unknown> | null {
  const { pending, sync } = store.getState()
  // 다 쓰지 못해도 표시가 남아 있어 다음에 켤 때 쓴다.
  return pending() ? Promise.race([sync(), later(CLOSING_MS)]) : null
}
