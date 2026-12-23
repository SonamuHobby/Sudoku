import { describe, expect, it } from 'vitest'
import { TRAIL } from '../../src/data/trail.ts'
import { formatGrid, parseGrid } from '../../src/engine/board.ts'
import { solveExact } from '../../src/engine/exactSolver.ts'
import { GRADE_RULES } from '../../src/engine/generator.ts'
import { solveLogically } from '../../src/engine/logicalSolver.ts'
import { TECHNIQUES, techniqueOf } from '../../src/engine/techniques/index.ts'
import type { Difficulty, TechniqueCode } from '../../src/engine/types.ts'

const LEVELS: readonly Difficulty[] = ['easy', 'medium', 'hard', 'expert', 'master']
const STEPS = ['board1', 'board2', 'gate'] as const

const puzzles = TRAIL.flatMap(station =>
  STEPS.map(step => ({ station, step, puzzle: station[step] })),
)

/** 표준 풀이. 끝까지 풀리지 않으면 실패한다 */
function ratingOf(givens: string) {
  const result = solveLogically(parseGrid(givens)!)
  if (result.status !== 'solved') throw new Error(`풀리지 않는 문제: ${givens}`)
  return result.rating!
}

describe('숲길 문제', () => {
  it('시안과 같은 순서의 정거장 11곳이고, 관문을 만들 수 없는 두 기법은 없다', () => {
    expect(TRAIL.map(station => techniqueOf(station.technique).name)).toEqual([
      '단일 후보',
      '행·열 내 유일 후보',
      '포인팅',
      '박스/라인 축소',
      '드러난 쌍',
      '숨겨진 쌍',
      '드러난 삼중쌍',
      'X-윙',
      'XY-윙',
      '소드피시',
      '단일 숫자 컬러링',
    ])
  })

  it('판 22개와 관문 11개가 서로 다르고, 번호와 등급이 정거장과 맞는다', () => {
    expect(puzzles).toHaveLength(33)
    expect(new Set(puzzles.map(({ puzzle }) => puzzle.givens)).size).toBe(33)
    for (const { station, step, puzzle } of puzzles) {
      expect(puzzle).toMatchObject({
        id: `t1:${station.technique}:${step}`,
        version: 'trail1',
        difficulty: LEVELS[techniqueOf(station.technique).tier - 1],
      })
      expect(puzzle).not.toHaveProperty('seed')
    }
  })

  it.each(puzzles)('$puzzle.id: 유일해, 단서 대칭, 옹이 수', ({ puzzle }) => {
    const givens = parseGrid(puzzle.givens)!
    const exact = solveExact(givens)
    if (exact.status !== 'unique') throw new Error(exact.status)
    const solved = solveLogically(givens)
    expect(solved.status).toBe('solved')
    expect(formatGrid(solved.values)).toBe(formatGrid(exact.solution))

    expect(givens.every((value, cell) => !value === !givens[80 - cell])).toBe(true)
    const clues = givens.filter(Boolean).length
    const [min, max] = GRADE_RULES[puzzle.difficulty].clues
    expect(clues).toBeGreaterThanOrEqual(min)
    expect(clues).toBeLessThanOrEqual(max)
    expect(ratingOf(puzzle.givens).knots).toBe(puzzle.knots)
  })

  it.each(puzzles)('$puzzle.id: 이 정거장의 기법을 쓰고, 아직 배우지 않은 기법은 쓰지 않는다', ({
    station,
    puzzle,
  }) => {
    const used = new Set(ratingOf(puzzle.givens).path.map(step => step.technique))
    expect(used).toContain(station.technique)
    const learned: TechniqueCode[] = ['FULL_HOUSE', 'HIDDEN_SINGLE_BOX']
    for (const { technique } of TRAIL.slice(0, TRAIL.indexOf(station) + 1)) learned.push(technique)
    expect([...used].filter(code => !learned.includes(code))).toEqual([])
  })
})

describe('TC-UNIT-19 관문', () => {
  const gates = TRAIL.map(({ technique, gate }) => ({ technique, givens: parseGrid(gate.givens)! }))

  it.each(gates)('$technique: 이 기법까지 쓰면 완주되고, 이 기법만 빼면 막힌다', ({
    technique,
    givens,
  }) => {
    const upTo = TECHNIQUES.filter(({ tier }) => tier <= techniqueOf(technique).tier)
    expect(solveLogically(givens, upTo).status).toBe('solved')
    const without = upTo.filter(({ code }) => code !== technique)
    expect(solveLogically(givens, without).status).toBe('stuck')
  })

  it('상급 이상의 관문은 더 어려운 기법까지 모두 써도 대상 기법 없이는 막힌다', () => {
    const escapes = gates.filter(({ technique, givens }) => {
      const others = TECHNIQUES.filter(({ code }) => code !== technique)
      return solveLogically(givens, others).status === 'solved'
    })
    // 초급과 중급 기법은 더 어려운 소거로 돌아갈 수 있다.
    expect(escapes.map(({ technique }) => technique)).toEqual([
      'NAKED_SINGLE',
      'HIDDEN_SINGLE_LINE',
      'POINTING_PAIR',
    ])
  })
})
