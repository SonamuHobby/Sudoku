import { create } from 'zustand'
import type { ISudokuRepository } from '../storage/repository.ts'
import type { PersistedSettings } from '../storage/types.ts'

export const DEFAULT_SETTINGS: PersistedSettings = {
  playerName: '',
  theme: 'pine',
  showConflicts: true,
  checkAnswers: false,
  highlightSameDigit: true,
  highlightPeers: true,
  highlightNotes: true,
  shadeBlocked: false,
  autoClearNotes: true,
  digitSize: 'normal',
  largeNotes: false,
  showTimer: true,
  focusMode: false,
  reduceMotion: false,
  muted: false,
  volume: 0.7,
  lastDifficulty: 'medium',
  pickForMe: true,
  nightAsked: false,
}

export interface SettingsState {
  settings: PersistedSettings
  saveFailed: boolean
  load(): Promise<void>
  update(patch: Partial<PersistedSettings>): Promise<void>
}

export const createSettingsStore = (repository: ISudokuRepository) =>
  create<SettingsState>()((set, get) => ({
    settings: DEFAULT_SETTINGS,
    saveFailed: false,

    async load() {
      const saved = await repository.loadSettings()
      // 맞춤이 생기기 전부터 쓰던 사람은 고르던 등급을 그대로 둔다.
      set({
        settings: saved
          ? { ...DEFAULT_SETTINGS, ...saved, pickForMe: saved.pickForMe ?? false }
          : DEFAULT_SETTINGS,
      })
    },

    async update(patch) {
      const settings = { ...get().settings, ...patch }
      set({ settings })
      try {
        await repository.saveSettings(settings)
        set({ saveFailed: false })
      } catch {
        // 이번 실행에서는 바꾼 값을 그대로 쓰고, 설정 화면에서 저장하지 못했다고 알린다.
        set({ saveFailed: true })
      }
    },
  }))
