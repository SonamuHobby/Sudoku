import { describe, expect, test } from 'vitest'
import { recommend } from '../../src/engine/recommend.ts'
import type { Difficulty, TechniqueCode } from '../../src/engine/types.ts'
import type { GameMode, PracticeStat, StatsGroup, StatsSummary } from '../../src/storage/types.ts'

const practiced = (technique: TechniqueCode, hit: number, total: number): PracticeStat => ({
  technique,
  total,
  recent: { hit, total: Math.min(total, 10) },
})

const group = (
  difficulty: Difficulty,
  hit: number,
  total: number,
  mode: GameMode = 'classic',
): StatsGroup => ({
  mode,
  difficulty,
  started: total,
  active: 0,
  completed: total,
  abandoned: 0,
  bestMs: null,
  bestPureMs: null,
  recentAvgMs: null,
  recentCount: total,
  noMistake: 0,
  noHint: hit,
  recentPure: { hit, total },
  recentDirect: { hit: 0, total },
})
const stats = (...groups: StatsGroup[]): StatsSummary => ({ groups })

describe('TC-UNIT-17 추천', () => {
  test('기록이 없으면 추천하지 않고 가장 쉬운 기법의 연습을 안내한다', () => {
    expect(recommend([], stats())).toEqual({ kind: 'basics', technique: 'FULL_HOUSE', attempts: 0 })
  })

  test('연습 4회까지는 성공률이 낮아도 복습을 권하지 않고, 5회부터 표본 수와 함께 권한다', () => {
    expect(recommend([practiced('X_WING', 0, 4)], stats())).toEqual({
      kind: 'basics',
      technique: 'FULL_HOUSE',
      attempts: 4,
    })
    expect(recommend([practiced('X_WING', 2, 5)], stats())).toEqual({
      kind: 'review',
      technique: 'X_WING',
      rate: { hit: 2, total: 5 },
    })
  })

  test('성공률이 꼭 60%면 복습을 권하지 않는다', () => {
    expect(recommend([practiced('X_WING', 3, 5)], stats())).toBeNull()
    expect(recommend([practiced('X_WING', 5, 10)], stats())).toMatchObject({ kind: 'review' })
    expect(recommend([practiced('X_WING', 6, 10)], stats())).toBeNull()
  })

  test('여러 기법이 해당하면 성공률이 가장 낮은 것을, 같으면 쉬운 것을 고른다', () => {
    const list = [
      practiced('XY_WING', 2, 5),
      practiced('X_WING', 2, 5),
      practiced('SWORDFISH', 4, 8),
      practiced('NAKED_PAIR', 0, 4),
    ]
    expect(recommend(list, stats())).toMatchObject({ technique: 'X_WING' })
  })

  test('완주 9판까지는 모두 무힌트여도 승급을 권하지 않고, 10판부터 권한다', () => {
    expect(recommend([], stats(group('medium', 9, 9)))).toMatchObject({ kind: 'basics' })
    expect(recommend([], stats(group('medium', 9, 10)))).toEqual({
      kind: 'step-up',
      difficulty: 'medium',
      next: 'hard',
      rate: { hit: 9, total: 10 },
    })
    expect(recommend([], stats(group('medium', 8, 10)))).toBeNull()
  })

  test('충분히 푼 난이도 가운데 가장 높은 곳만 보고, 마스터에서는 승급을 권하지 않는다', () => {
    const both = stats(group('easy', 10, 10), group('medium', 5, 10))
    expect(recommend([], both)).toBeNull()
    expect(recommend([], stats(group('easy', 10, 10), group('medium', 3, 3)))).toMatchObject({
      next: 'medium',
    })
    expect(recommend([], stats(group('master', 10, 10)))).toBeNull()
  })

  test('난이도를 직접 고르지 않는 모드의 기록은 승급에 쓰지 않는다', () => {
    const others = stats(group('hard', 10, 10, 'daily'), group('easy', 10, 10, 'custom'))
    expect(recommend([], others)).toMatchObject({ kind: 'basics' })
  })

  test('복습과 승급이 모두 해당하면 복습을 먼저 권한다', () => {
    const strong = stats(group('easy', 10, 10))
    expect(recommend([practiced('NAKED_SINGLE', 1, 6)], strong)).toMatchObject({ kind: 'review' })
  })
})
