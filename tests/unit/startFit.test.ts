import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PUZZLES } from '../../src/data/puzzles.ts'
import type { FitPlan } from '../../src/engine/fit.ts'
import { startFit } from '../../src/state/startGame.ts'
import { CancelledError } from '../../src/state/workerClient.ts'

const fake = vi.hoisted(() => ({
  settings: { lastDifficulty: 'medium' },
  update: vi.fn(async () => {}),
  startNew: vi.fn(),
  getFitGames: vi.fn(async () => []),
  nextFit: vi.fn(),
  next: vi.fn(),
  prepareFit: vi.fn(async () => {}),
  prepare: vi.fn(async () => {}),
}))
vi.mock('../../src/state/stores.ts', () => ({
  repository: { getFitGames: fake.getFitGames },
  useGameStore: { getState: () => ({ startNew: fake.startNew }) },
  useSettingsStore: { getState: () => ({ settings: fake.settings, update: fake.update }) },
}))
vi.mock('../../src/state/supply.ts', () => ({ supply: fake }))

const puzzle = PUZZLES.find(one => one.difficulty === 'hard')!
const plan: FitPlan = { difficulty: 'hard', weight: 20, up: false, first: false }

beforeEach(() => {
  vi.clearAllMocks()
  fake.settings = { lastDifficulty: 'medium' }
  fake.nextFit.mockResolvedValue({ puzzle, plan })
  fake.next.mockResolvedValue(puzzle)
})

describe('맞춤으로 시작하기', () => {
  it('고른 등급을 남기고 클래식으로 시작한 뒤 다음 예비를 준비한다', async () => {
    await startFit('old')
    expect(fake.update).toHaveBeenCalledExactlyOnceWith({ lastDifficulty: 'hard' })
    expect(fake.startNew).toHaveBeenCalledExactlyOnceWith(puzzle, {
      mode: 'classic',
      replaceId: 'old',
    })
    expect(fake.prepareFit).toHaveBeenCalledExactlyOnceWith(plan)
  })

  it('등급이 그대로면 설정을 다시 저장하지 않는다', async () => {
    fake.settings = { lastDifficulty: 'hard' }
    await startFit()
    expect(fake.update).not.toHaveBeenCalled()
    expect(fake.startNew).toHaveBeenCalledOnce()
  })

  it('기록을 읽지 못하면 마지막 등급의 새 판을 연다', async () => {
    fake.getFitGames.mockRejectedValueOnce(new Error('저장소 오류'))
    fake.nextFit.mockImplementation((load: () => Promise<FitPlan>) => load())
    await startFit('old')
    expect(fake.next).toHaveBeenCalledExactlyOnceWith('medium')
    expect(fake.startNew).toHaveBeenCalledExactlyOnceWith(puzzle, {
      mode: 'classic',
      replaceId: 'old',
    })
    expect(fake.update).not.toHaveBeenCalled()
    expect(fake.prepareFit).not.toHaveBeenCalled()
  })

  it('취소하면 다른 판을 열지 않고 취소를 그대로 알린다', async () => {
    fake.nextFit.mockRejectedValue(new CancelledError('취소'))
    await expect(startFit()).rejects.toBeInstanceOf(CancelledError)
    expect(fake.next).not.toHaveBeenCalled()
    expect(fake.startNew).not.toHaveBeenCalled()
  })
})
