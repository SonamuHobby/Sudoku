import { create } from 'zustand'
import type { FoundUpdate, UpdateError, updater } from '../platform/updater.ts'

/** 다음에 켤 때까지 남겨 둘 것. 기기마다 다르므로 설정과 함께 옮기지 않는다 */
export interface UpdateMemo {
  /** 새 버전을 저절로 받아 끌 때 설치한다 */
  auto: boolean
  /** 지난번에 켠 버전. 이 기능이 생기고 처음이면 null */
  version: string | null
}

/** unsaved는 마지막 입력을 저장하지 못해 설치하지 않았다 */
export type InstallProblem = Exclude<UpdateError, 'offline'> | 'unsaved'

type CheckResult = 'latest' | 'offline' | 'failed'

export interface UpdateState {
  /** 지금 켜져 있는 버전. 알아보기 전에는 빈 글 */
  version: string
  /** 새 버전이 되어 처음 켰다. 첫 화면을 떠나면 false */
  updated: boolean
  auto: boolean
  step: 'idle' | 'checking' | 'downloading' | 'ready' | 'installing'
  /** 찾은 새 버전. 내려받는 중이거나 받아 두었을 때만 있다 */
  next: FoundUpdate | null
  /** 사용자가 직접 확인한 결과. 저절로 확인하다 실패한 것은 알리지 않는다 */
  result: CheckResult | null
  /** 지금 업데이트를 눌렀지만 설치하지 못한 까닭 */
  problem: InstallProblem | null
  /** 앱을 켤 때 한 번 */
  start(): Promise<void>
  /** 저절로 확인할 때가 되었으면 확인한다 */
  tick(): Promise<void>
  /** 사용자가 직접 확인한다 */
  check(): Promise<void>
  /** 저장을 마치고 설치한 뒤 다시 켠다. 받아 둔 것이 없으면 먼저 확인해 받는다 */
  updateNow(): Promise<void>
  setAuto(auto: boolean): void
  /** 업데이트했다는 안내를 보았다 */
  acknowledge(): void
}

interface Deps {
  updater: typeof updater
  memory: { read(): UpdateMemo; write(memo: UpdateMemo): void }
  /** 풀던 판과 계정까지 저장한다. 마지막 입력을 저장하지 못했으면 false */
  save(): Promise<boolean>
  now(): number
}

/** 저절로 확인하는 간격 */
const EVERY_MS = 6 * 60 * 60_000

const parts = (version: string): number[] => version.split('.').map(Number)
/** 1.0.12는 1.0.9보다 새롭다 */
export function isNewer(version: string, than: string): boolean {
  const before = parts(than)
  const at = parts(version).findIndex((part, i) => part !== before[i])
  return at >= 0 && parts(version)[at]! > before[at]!
}

/** 달라진 점에서 그 언어로 쓴 글을 고른다. 없으면 영어, 언어별로 나누지 않은 글이면 그대로 */
export function notesIn(language: string, notes: string): string {
  try {
    const texts = JSON.parse(notes) as Record<string, unknown> | null
    const text = texts?.[language] ?? texts?.en
    return typeof text === 'string' ? text : notes
  } catch {
    return notes
  }
}

export function createUpdate({ updater, memory, save, now }: Deps) {
  let running: Promise<CheckResult | null> | null = null
  /** 마지막으로 저절로 확인을 마친 때. 인터넷이 없었으면 남기지 않아 다음 차례에 다시 본다 */
  let checkedAt = -Infinity

  const store = create<UpdateState>()((set, get) => {
    /** 확인하고 있으면 내려받는다. 받아 두었으면 null */
    const round = async (): Promise<CheckResult | null> => {
      set({ step: 'checking' })
      try {
        const next = await updater.check()
        if (next) {
          set({ step: 'downloading', next })
          await updater.download()
        }
        checkedAt = now()
        set({ step: next ? 'ready' : 'idle' })
        return next ? null : 'latest'
      } catch (error) {
        set({ step: 'idle', next: null })
        if (error === 'offline') return 'offline'
        checkedAt = now()
        return 'failed'
      }
    }
    /** 겹쳐 부르면 하던 것을 함께 기다린다. 받아 둔 것이 있으면 다시 확인하지 않는다 */
    const look = async (): Promise<CheckResult | null> => {
      const { step } = get()
      if (step === 'ready' || step === 'installing') return null
      running ??= round().finally(() => (running = null))
      return running
    }

    return {
      version: '',
      updated: false,
      auto: memory.read().auto,
      step: 'idle',
      next: null,
      result: null,
      problem: null,

      async start() {
        const version = await updater.version()
        const memo = memory.read()
        if (memo.version !== version) memory.write({ ...memo, version })
        set({ version, updated: memo.version !== null && isNewer(version, memo.version) })
        await get().tick()
      },

      async tick() {
        if (!get().auto || now() - checkedAt < EVERY_MS) return
        await look()
      },

      async check() {
        set({ result: null })
        set({ result: await look() })
      },

      async updateNow() {
        if (get().step === 'installing') return
        set({ problem: null })
        await get().check()
        if (get().step !== 'ready') return
        set({ step: 'installing' })
        try {
          if (await save()) await updater.install(true)
          else set({ problem: 'unsaved' })
        } catch (error) {
          set({ problem: error === 'busy' ? 'busy' : 'failed' })
        }
        set({ step: 'ready' })
      },

      setAuto(auto) {
        memory.write({ ...memory.read(), auto })
        set({ auto })
        void get().tick()
      },

      acknowledge() {
        if (get().updated) set({ updated: false })
      },
    }
  })

  return {
    store,
    /** 게임을 끌 때 저장을 모두 마친 뒤 할 설치. 받아 둔 것이 없거나 자동 업데이트를 껐으면 null */
    closing(): (() => Promise<void>) | null {
      const { auto, step } = store.getState()
      return auto && step === 'ready' ? () => updater.install(false) : null
    },
  }
}
