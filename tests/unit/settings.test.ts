import { describe, expect, it } from 'vitest'
import { createSettingsStore, DEFAULT_SETTINGS } from '../../src/state/createSettingsStore.ts'
import { MemoryRepository } from '../../src/storage/repository.ts'
import type { PersistedSettings } from '../../src/storage/types.ts'

const loaded = async (saved?: PersistedSettings): Promise<PersistedSettings> => {
  const repository = new MemoryRepository()
  if (saved) await repository.saveSettings(saved)
  const store = createSettingsStore(repository)
  await store.getState().load()
  return store.getState().settings
}

describe('설정 불러오기', () => {
  it('처음 켠 사람은 맞춤으로 시작한다', async () => {
    expect(await loaded()).toEqual(DEFAULT_SETTINGS)
    expect(DEFAULT_SETTINGS.pickForMe).toBe(true)
  })

  it('맞춤이 생기기 전부터 쓰던 사람은 고르던 등급이 그대로다', async () => {
    const { pickForMe: _, ...before } = { ...DEFAULT_SETTINGS, lastDifficulty: 'hard' as const }
    const settings = await loaded(before as PersistedSettings)
    expect(settings).toMatchObject({ pickForMe: false, lastDifficulty: 'hard' })
  })

  it('직접 켜거나 끈 맞춤은 그대로다', async () => {
    for (const pickForMe of [true, false]) {
      expect((await loaded({ ...DEFAULT_SETTINGS, pickForMe })).pickForMe).toBe(pickForMe)
    }
  })
})
