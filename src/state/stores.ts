import { IndexedDbRepository } from '../storage/indexedDbRepository.ts'
import { coach } from './coachClient.ts'
import { createGameStore } from './createGameStore.ts'
import { createSettingsStore } from './createSettingsStore.ts'

export const repository = new IndexedDbRepository()
export const useSettingsStore = createSettingsStore(repository)
export const useGameStore = createGameStore({
  repository,
  coach,
  settings: () => useSettingsStore.getState().settings,
})
