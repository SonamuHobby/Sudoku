import { describe, expect, it } from 'vitest'
import { compareWeight, type FitGame, fitPlan } from '../../src/engine/fit.ts'
import { weightOf } from '../../src/engine/weight.ts'
import type { Difficulty } from '../../src/engine/types.ts'

const WEIGHT: Record<Difficulty, number> = { easy: 4.5, medium: 9, hard: 22, expert: 24, master: 29 }

/** 차례로 끝낸 판. 뒤에 쓴 것일수록 나중에 끝났다 */
const games = (...list: (Partial<FitGame> & { difficulty: Difficulty })[]): FitGame[] =>
  list.map((game, i) => ({
    id: `g${String(i).padStart(3, '0')}`,
    puzzleId: `p${i}`,
    completed: true,
    endedAt: new Date(Date.UTC(2026, 0, 1) + i * 3_600_000).toISOString(),
    elapsedMs: 600_000,
    hintsUsed: 0,
    mistakes: 0,
    weight: WEIGHT[game.difficulty],
    ...game,
  }))
const repeat = <T>(count: number, item: T): T[] => Array<T>(count).fill(item)
/** 고른 판을 언제나 같은 결과로 끝내는 사람 */
function follow(count: number, change: Partial<FitGame> = {}, start: FitGame[] = []): FitGame[] {
  const list = [...start]
  while (list.length < start.length + count) {
    const { difficulty, weight } = fitPlan(list)
    const [next] = games({ difficulty, weight, ...change })
    const i = list.length
    list.push({
      ...next!,
      id: `f${String(i).padStart(3, '0')}`,
      puzzleId: `f${i}`,
      endedAt: new Date(Date.UTC(2026, 1, 1) + i * 3_600_000).toISOString(),
    })
  }
  return list
}

describe('TC-UNIT-25 판의 무게', () => {
  it('단계마다 걸리는 시간을 분으로 더한다', () => {
    expect(
      weightOf([
        { technique: 'FULL_HOUSE' },
        { technique: 'HIDDEN_SINGLE_BOX' },
        { technique: 'HIDDEN_SINGLE_LINE' },
        { technique: 'NAKED_SINGLE' },
        { technique: 'X_WING' },
      ]),
    ).toBeCloseTo((6 + 6 + 24 + 107 + 161) / 60)
    expect(weightOf([])).toBe(0)
  })
})

describe('TC-UNIT-25 맞춤 판', () => {
  it('기록이 없으면 가운데쯤의 중급으로 시작한다', () => {
    const plan = fitPlan([])
    expect(plan).toMatchObject({ difficulty: 'medium', up: false, first: true })
    expect(plan.weight).toBeCloseTo(9.2)
  })

  it('혼자 풀면 무거워지고, 도움을 받으면 가벼워지고, 그만두면 더 가벼워진다', () => {
    const weights = [{}, { hintsUsed: 1 }, { completed: false }].map(
      change => fitPlan(games({ difficulty: 'medium', ...change })).weight,
    )
    expect(weights[0]).toBeGreaterThan(9.2 * 1.3)
    expect(weights[1]).toBeLessThan(9.2)
    expect(weights[2]).toBeLessThan(weights[1]!)
  })

  it('처음부터 잘하는 사람은 여섯 판 안에 전문가 이상을 만난다', () => {
    const list = follow(6)
    expect(['expert', 'master']).toContain(list.at(-1)!.difficulty)
  })

  it('고전하는 사람은 세 판 안에 초급으로 내려간다', () => {
    expect(fitPlan(follow(3, { completed: false })).difficulty).toBe('easy')
  })

  it('혼자 완주한 최고 등급보다 한 단계 위까지만 고른다', () => {
    let list: FitGame[] = []
    const levels = ['easy', 'medium', 'hard', 'expert', 'master']
    for (let i = 0; i < 12; i++) {
      const best = Math.max(0, ...list.map(game => levels.indexOf(game.difficulty)))
      expect(levels.indexOf(fitPlan(list).difficulty)).toBeLessThanOrEqual(best + 1)
      list = follow(1, {}, list)
    }
  })

  it('고전한 뒤에는 한 단계 위를 네 판에 한 번만 섞는다', () => {
    // 상급까지 혼자 풀었고, 원하는 무게는 상급과 전문가에 모두 들어간다.
    const hard = { difficulty: 'hard', weight: 25 } as const
    const list = [hard, hard, { ...hard, hintsUsed: 1 }] as (typeof hard & { hintsUsed?: number })[]
    const picks: boolean[] = []
    for (let i = 0; i < 9; i++) {
      const plan = fitPlan(games(...list))
      expect(plan.weight).toBeGreaterThan(15.3)
      expect(plan.weight).toBeLessThan(36.6)
      picks.push(plan.up)
      list.push(plan.weight < 22 ? hard : { ...hard, hintsUsed: 1 })
    }
    // 이미 세 판을 풀었으므로 바로 다음이 네 번째 판이다.
    expect(picks).toEqual([true, false, false, false, true, false, false, false, true])
  })

  it('직접 고른 어려운 판을 혼자 풀면 크게 올라간다', () => {
    const medium = fitPlan(games({ difficulty: 'medium' })).weight
    const master = fitPlan(games({ difficulty: 'master' })).weight
    expect(master).toBeGreaterThan(medium * 1.15)
  })

  it('3분이 되기 전에 그만둔 판은 세지 않는다', () => {
    const quit = { difficulty: 'medium', completed: false } as const
    expect(fitPlan(games({ ...quit, elapsedMs: 179_999 }))).toEqual(fitPlan([]))
    expect(fitPlan(games({ ...quit, elapsedMs: 180_000 }))).not.toEqual(fitPlan([]))
  })

  it('바로 알려 주는 판에서만 실수 세 번을 도움으로 본다', () => {
    const weight = (change: Partial<FitGame>): number =>
      fitPlan(games({ difficulty: 'medium', ...change })).weight
    expect(weight({ mistakes: 9 })).toBe(weight({}))
    expect(weight({ checked: true, mistakes: 2 })).toBe(weight({}))
    expect(weight({ checked: true, mistakes: 3 })).toBe(weight({ hintsUsed: 1 }))
  })

  it('같은 문제는 처음 완주한 한 번만 센다', () => {
    const again = { difficulty: 'medium', puzzleId: 'same' } as const
    expect(fitPlan(games(again, again, { ...again, hintsUsed: 3 }))).toEqual(fitPlan(games(again)))
  })

  it('그만두었던 문제를 다시 시작해 완주하면 도움을 받은 것과 같다', () => {
    const again = { difficulty: 'medium', puzzleId: 'same' } as const
    const helped = fitPlan(games({ ...again, hintsUsed: 1 }))
    expect(fitPlan(games({ ...again, completed: false }, again))).toEqual(helped)
    // 열자마자 닫은 시도는 없던 것과 같다.
    expect(fitPlan(games({ ...again, completed: false, elapsedMs: 5000 }, again))).toEqual(
      fitPlan(games(again)),
    )
  })

  it('받은 순서와 상관없이 같은 답을 낸다', () => {
    const list = games(
      ...repeat(5, { difficulty: 'medium' as const }),
      { difficulty: 'hard', hintsUsed: 2 },
      { difficulty: 'hard', completed: false },
      { difficulty: 'expert' },
    )
    const mixed = [3, 7, 0, 5, 2, 6, 1, 4].map(i => list[i]!)
    expect(fitPlan(mixed)).toEqual(fitPlan(list))
    // 끝난 시각이 같으면 ID 순서를 따른다.
    const tied = list.map(game => ({ ...game, endedAt: list[0]!.endedAt }))
    expect(fitPlan([...tied].reverse())).toEqual(fitPlan(tied))
  })

  it('아주 많이 이기거나 져도 만들 수 있는 무게 안에 있다', () => {
    const top = fitPlan(follow(60))
    expect(top.difficulty).toBe('master')
    expect(top.weight).toBeLessThanOrEqual(43.8)
    const bottom = fitPlan(follow(60, { completed: false }))
    expect(bottom.difficulty).toBe('easy')
    expect(bottom.weight).toBeGreaterThanOrEqual(4.4)
  })
})

describe('TC-UNIT-25 다음 판의 이유', () => {
  it('10%보다 많이 다를 때만 어렵거나 가볍다고 한다', () => {
    expect(compareWeight(11.1, 10)).toBe('harder')
    expect(compareWeight(11, 10)).toBe('similar')
    expect(compareWeight(9, 10)).toBe('similar')
    expect(compareWeight(8.9, 10)).toBe('lighter')
  })
})
