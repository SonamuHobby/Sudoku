import { describe, expect, it } from 'vitest'
import type { Difficulty } from '../../src/engine/types.ts'
import { gamesText, nextTitleText } from '../../src/components/common/growthText.ts'
import { counted, highlightsOf, latestGrade } from '../../src/components/records/highlights.ts'
import {
  bestOf,
  conesFrom,
  conesOf,
  gamesToReach,
  growthOf,
  prospectOf,
  TITLES,
} from '../../src/storage/growth.ts'
import { toRing } from '../../src/storage/repository.ts'
import type { GameMode, GameRecord, RingRecord } from '../../src/storage/types.ts'
import { newGame, RESULT } from '../contract/repositoryContract.ts'

const DIFFICULTIES: Difficulty[] = ['easy', 'medium', 'hard', 'expert', 'master']
const MODES: GameMode[] = [
  'classic',
  'daily',
  'weekly',
  'monthly',
  'trail',
  'custom',
  'diagonal',
  'killer',
]

describe('TC-UNIT-20 솔방울', () => {
  const clean = { hintsUsed: 0, mistakes: 0 }
  const rough = { hintsUsed: 2, mistakes: 1 }

  it('등급이 높을수록 많고, 힌트나 실수 없이 풀면 더 얻는다', () => {
    const of = (more: typeof clean): number[] =>
      DIFFICULTIES.map(difficulty => conesOf({ mode: 'classic', difficulty, ...more }))
    expect(of(rough)).toEqual([10, 20, 35, 60, 100])
    expect(of(clean)).toEqual([15, 30, 52, 90, 150])
    expect(conesOf({ mode: 'killer', difficulty: 'hard', hintsUsed: 0, mistakes: 3 })).toBe(45)
    expect(conesOf({ mode: 'trail', difficulty: 'hard', hintsUsed: 1, mistakes: 0 })).toBe(42)
  })

  it('도전은 더 얻고, 가져온 문제는 등급과 상관없이 5개다', () => {
    expect(conesOf({ mode: 'daily', difficulty: 'medium', ...rough })).toBe(30)
    expect(conesOf({ mode: 'weekly', difficulty: 'expert', ...rough })).toBe(90)
    expect(conesOf({ mode: 'monthly', difficulty: 'master', ...clean })).toBe(210)
    for (const difficulty of DIFFICULTIES) {
      expect(conesOf({ mode: 'custom', difficulty, ...clean })).toBe(5)
    }
  })

  it('서로 다른 문제는 한 판씩 더한 값과 같다', () => {
    const finished = MODES.flatMap(mode =>
      DIFFICULTIES.flatMap(difficulty =>
        [0, 1, 2, 3].map((kind): GameRecord => {
          const { activeSlot: _, ...game } = newGame(`${mode}-${difficulty}-${kind}`)
          return {
            ...game,
            mode,
            difficulty,
            hintsUsed: kind & 1,
            mistakes: kind & 2,
            status: 'completed',
            endedAt: '2026-12-23T00:00:00.000Z',
            result: RESULT,
          }
        }),
      ),
    )
    const one = finished.reduce((sum, game) => sum + conesOf(game), 0)
    expect(one).toBeGreaterThan(0)
    expect(conesFrom(finished.map(toRing)).total).toBe(one)
    expect(conesFrom([])).toEqual({ total: 0, last: null })
  })

  it('같은 문제는 가장 잘 푼 한 번만 세고, 더 잘 풀면 늘어난 만큼만 얻는다', () => {
    const played = (id: string, day: number, more: Partial<GameRecord>): GameRecord => {
      const { activeSlot: _, ...game } = newGame(id)
      const endedAt = `2026-12-0${day}T00:00:00.000Z`
      return { ...game, puzzleId: 'same', status: 'completed', endedAt, result: RESULT, ...more }
    }
    const [first, better, worse] = [
      played('a', 1, { hintsUsed: 1, mistakes: 1 }),
      played('b', 2, { hintsUsed: 0, mistakes: 1 }),
      played('c', 3, { hintsUsed: 3, mistakes: 0 }),
    ]
    expect(conesFrom([first])).toEqual({ total: 10, last: { gameId: 'a', gained: 10 } })
    expect(conesFrom([first, better])).toEqual({ total: 13, last: { gameId: 'b', gained: 3 } })
    expect(conesFrom([first, better, worse])).toEqual({
      total: 13,
      last: { gameId: 'c', gained: 0 },
    })
  })
})

describe('TC-UNIT-21 틀린 숫자를 바로 알려 주는 판', () => {
  const hard = { mode: 'classic', difficulty: 'hard', hintsUsed: 0 } as const

  it('실수마다 10%씩, 많아도 절반까지 깎는다', () => {
    const of = (mistakes: number) => conesOf({ ...hard, mistakes, checked: true })
    // 실수가 있으면 실수 없이 받는 7개도 없다: 45개의 90%, 80%, ...
    expect([0, 1, 2, 3, 5, 6, 40].map(of)).toEqual([52, 41, 36, 32, 23, 23, 23])
    expect(conesOf({ ...hard, mistakes: 40 })).toBe(45)
  })

  it('풀고 있는 판에서 얻을 양은 바로 알려 주는 판에서만 실수를 반영한다', () => {
    expect(prospectOf({ ...hard, mistakes: 0, checked: true }, 0)).toEqual({ gain: 52, bonus: 0, lost: 0 })
    expect(prospectOf({ ...hard, mistakes: 2, checked: true }, 0)).toEqual({ gain: 36, bonus: 0, lost: 16 })
    // 스스로 찾는 판에서는 실수를 했는지 알 수 없어야 한다.
    const same = { gain: 45, bonus: 7, lost: 0 }
    for (const mistakes of [0, 1, 9]) expect(prospectOf({ ...hard, mistakes }, 0)).toEqual(same)
  })

  it('전에 푼 문제는 이미 받은 만큼을 뺀다', () => {
    expect(prospectOf({ ...hard, mistakes: 0 }, 41)).toEqual({ gain: 4, bonus: 7, lost: 0 })
    expect(prospectOf({ ...hard, mistakes: 0 }, 52)).toEqual({ gain: 0, bonus: 0, lost: 0 })
    const played = { ...hard, puzzleId: 'p', mistakes: 1 }
    expect(bestOf([played, { ...played, checked: true }, { ...played, puzzleId: 'q', mistakes: 0 }], 'p')).toBe(45)
    expect(bestOf([], 'p')).toBe(0)
  })
})

describe('TC-UNIT-20 칭호', () => {
  it('열두 단계이고 필요한 솔방울이 계속 늘어난다', () => {
    expect(TITLES).toHaveLength(12)
    expect(TITLES[0]).toEqual({ name: '씨앗', cones: 0 })
    TITLES.slice(1).forEach(({ cones }, i) => expect(cones).toBeGreaterThan(TITLES[i]!.cones))
  })

  it('경계에서 정확히 다음 칭호로 넘어간다', () => {
    TITLES.forEach((title, step) => {
      expect(growthOf(title.cones)).toMatchObject({ step, title, progress: step === 11 ? 1 : 0 })
      if (step) expect(growthOf(title.cones - 1)).toMatchObject({ step: step - 1, left: 1 })
    })
    expect(growthOf(65)).toEqual({
      total: 65,
      step: 1,
      title: { name: '뿌리', cones: 30 },
      next: { name: '새싹', cones: 100 },
      left: 35,
      progress: 0.5,
    })
    expect(growthOf(99_999)).toMatchObject({ step: 11, next: null, left: 0, progress: 1 })
  })

  it('남은 양을 확실히 닿는 판 수로 바꾼다', () => {
    expect(gamesToReach(35, 'hard')).toBe(1)
    expect(gamesToReach(36, 'hard')).toBe(2)
    expect(gamesToReach(1, 'master')).toBe(1)
    // 바로 알려 주는 판은 절반까지 깎일 수 있다.
    expect(gamesToReach(36, 'hard', true)).toBe(2)
    expect(gamesToReach(37, 'hard', true)).toBe(3)
    expect([1, 4, 10, 11, 1200].map(gamesText)).toEqual(['한 판', '네 판', '열 판', '11판', '1,200판'])
    const easy = { lastDifficulty: 'easy', checkAnswers: false } as const
    expect(nextTitleText(growthOf(60), easy)).toEqual([
      '다음 칭호 새싹까지 솔방울 40개',
      '초급 네 판이면 닿습니다.',
    ])
    expect(nextTitleText(growthOf(60), { ...easy, checkAnswers: true })[1]).toBe(
      '초급 여덟 판이면 닿습니다.',
    )
    expect(nextTitleText(growthOf(12_000), easy)).toEqual(['마지막 칭호까지 왔습니다.', ''])
  })
})

describe('통계 요약 카드', () => {
  const NOW = new Date('2026-12-23T12:00:00.000Z')
  let id = 0
  const ring = (daysAgo: number, seconds: number, more: Partial<RingRecord> = {}): RingRecord => ({
    id: String(id),
    puzzleId: String(id++),
    endedAt: new Date(NOW.getTime() - daysAgo * 86_400_000).toISOString(),
    mode: 'classic',
    difficulty: 'easy',
    ring: [],
    seals: RESULT.seals,
    knotCount: 0,
    elapsedMs: seconds * 1000,
    mistakes: 0,
    hintsUsed: 0,
    directReveals: 0,
    usedNotes: false,
    ...more,
  })

  it('전체 수와 최근 7일에 늘어난 수를 센다', () => {
    const rings = [
      ring(30, 300, { hintsUsed: 1 }),
      ring(8, 280, { mistakes: 2 }),
      ring(3, 260, { hintsUsed: 2 }),
      ring(0, 240),
    ]
    const found = highlightsOf(rings, NOW)
    expect(found.completed).toEqual({ value: 4, added: 2 })
    expect(found.noHint).toEqual({ value: 2, added: 1 })
    expect(found.noMistake).toEqual({ value: 3, added: 2 })
    expect(found.best).toEqual({ ms: 240_000, savedMs: 40_000 })
  })

  it('비교할 판이 없거나 1초도 차이 나지 않으면 변화가 없다', () => {
    expect(highlightsOf([ring(1, 200)], NOW)).toMatchObject({
      best: { ms: 200_000, savedMs: 0 },
      average: { ms: 200_000, savedMs: 0, games: 1, before: 0 },
    })
    // 최근 7일에 더 빠른 판이 없으면 가장 빠른 시간은 그대로다.
    expect(highlightsOf([ring(9, 200), ring(1, 230)], NOW).best.savedMs).toBe(0)
    expect(highlightsOf([ring(9, 200), ring(1, 199.5)], NOW).best.savedMs).toBe(0)
  })

  it('평균은 최근 10판을 그 앞 10판과 비교하고, 느려지면 음수다', () => {
    const slow = Array.from({ length: 12 }, () => ring(20, 400))
    const fast = Array.from({ length: 10 }, () => ring(2, 300))
    expect(highlightsOf([...slow, ...fast], NOW).average).toEqual({
      ms: 300_000,
      savedMs: 100_000,
      games: 10,
      before: 10,
    })
    expect(highlightsOf([...fast.slice(0, 3), ...slow.slice(0, 10)], NOW).average).toEqual({
      ms: 400_000,
      savedMs: -100_000,
      games: 10,
      before: 3,
    })
  })

  it('가져온 문제는 빼고, 마지막에 푼 등급을 먼저 고른다', () => {
    const rings = [
      ring(3, 100),
      ring(2, 100, { difficulty: 'hard' }),
      ring(1, 1, { mode: 'custom', difficulty: 'master' }),
    ]
    expect(counted(rings)).toHaveLength(2)
    expect(latestGrade(counted(rings))).toBe('hard')
    expect(latestGrade([])).toBeUndefined()
  })
})
