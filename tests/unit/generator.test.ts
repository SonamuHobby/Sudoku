import { describe, expect, it } from 'vitest'
import { digitToBit } from '../../src/engine/bitmask.ts'
import { parseGrid } from '../../src/engine/board.ts'
import {
  advancedSteps,
  generateClassic,
  GRADE_RULES,
  lastKnotAt,
} from '../../src/engine/generator.ts'
import { applyStep, createState, rate, solveLogically } from '../../src/engine/logicalSolver.ts'
import { freeSeed } from '../../src/engine/seed.ts'
import type { Difficulty, SolveStep, TechniqueCode } from '../../src/engine/types.ts'

const LEVELS = Object.keys(GRADE_RULES) as Difficulty[]

/** docs/03 3.2의 표를 구현과 따로 옮겨 적었다: 단서 수, 최고 기법, Tier 3 이상 단계 수 */
type Range = [number, number]
const TABLE: Record<Difficulty, { clues: Range; tier: number; advanced: Range }> = {
  easy: { clues: [36, 40], tier: 1, advanced: [0, 0] },
  medium: { clues: [30, 36], tier: 2, advanced: [0, 0] },
  hard: { clues: [26, 32], tier: 3, advanced: [2, 8] },
  expert: { clues: [24, 30], tier: 4, advanced: [3, 14] },
  master: { clues: [22, 30], tier: 5, advanced: [4, 30] },
}
const TIERS: Record<TechniqueCode, number> = {
  FULL_HOUSE: 1,
  HIDDEN_SINGLE_BOX: 1,
  NAKED_SINGLE: 1,
  HIDDEN_SINGLE_LINE: 2,
  POINTING_PAIR: 2,
  BOX_LINE_REDUCTION: 3,
  NAKED_PAIR: 3,
  HIDDEN_PAIR: 3,
  NAKED_TRIPLE: 3,
  HIDDEN_TRIPLE: 4,
  NAKED_QUAD: 4,
  X_WING: 4,
  XY_WING: 4,
  SWORDFISH: 5,
  SIMPLE_COLORING: 5,
  CAGE_SUM: 0,
  CAGE_45: 0,
}

const between = (x: number, [min, max]: Range): void => {
  expect(x).toBeGreaterThanOrEqual(min)
  expect(x).toBeLessThanOrEqual(max)
}

/** 엔진과 코드를 나누지 않는 단순 탐색. 빈칸을 앞에서부터 채우며 해를 두 개까지 센다. */
function countSolutions(grid: readonly number[]): { count: number; first: number[] } {
  const values = [...grid]
  let count = 0
  let first: number[] = []
  const fits = (cell: number, digit: number): boolean => {
    const row = Math.floor(cell / 9)
    const col = cell % 9
    for (let i = 0; i < 9; i++) {
      if (values[row * 9 + i] === digit || values[i * 9 + col] === digit) return false
      const r = row - (row % 3) + Math.floor(i / 3)
      const c = col - (col % 3) + (i % 3)
      if (values[r * 9 + c] === digit) return false
    }
    return true
  }
  const go = (from: number): void => {
    let cell = from
    while (cell < 81 && values[cell]) cell++
    if (cell === 81) {
      if (++count === 1) first = [...values]
      return
    }
    for (let digit = 1; digit <= 9 && count < 2; digit++) {
      if (!fits(cell, digit)) continue
      values[cell] = digit
      go(cell + 1)
      values[cell] = 0
    }
  }
  go(0)
  return { count, first }
}

describe.each(LEVELS)('TC-UNIT-05 생성 품질: %s', level => {
  const rule = TABLE[level]

  it.each(Array.from({ length: 12 }, (_, i) => freeSeed('classic', level, `check${i + 1}`)))(
    '%s',
    { timeout: 30_000 },
    seed => {
      const { puzzle, boards } = generateClassic(seed, level)
      // 대체 문제로 채우지 않는다. 고정 시드가 모두 새 문제를 만들어야 한다.
      expect(puzzle).toMatchObject({ id: seed, seed, version: 'v1', difficulty: level })
      expect(boards).toBeLessThanOrEqual(1000)
      const givens = parseGrid(puzzle!.givens)!

      givens.forEach((value, cell) => expect(!!value).toBe(!!givens[80 - cell]))
      between(givens.filter(Boolean).length, rule.clues)
      if (level === 'easy') {
        expect(givens.filter(value => !value).length).toBeGreaterThanOrEqual(41)
      }

      const { count, first: solution } = countSolutions(givens)
      expect(count).toBe(1)

      const logical = solveLogically(givens)
      if (logical.status !== 'solved' || !logical.rating) throw new Error('논리로 풀리지 않습니다')
      expect(logical.values).toEqual(solution)
      const { path, maxTier, knots } = logical.rating
      const tiers = path.map(step => TIERS[step.technique])
      expect(Math.max(...tiers)).toBe(rule.tier)
      expect(maxTier).toBe(rule.tier)
      between(tiers.filter(tier => tier >= 3).length, rule.advanced)
      expect(puzzle!.knots).toBe(knots)

      // 단계마다 실제로 진행되고, 놓는 숫자는 해답이며, 해답 후보를 지우지 않는다.
      const state = createState(givens)
      for (const step of path) {
        if (step.place) {
          expect(state.values[step.place.cell]).toBe(0)
          expect(step.place.digit).toBe(solution[step.place.cell])
        } else {
          expect(step.eliminations.length).toBeGreaterThan(0)
        }
        for (const { cell, mask } of step.eliminations) {
          expect(mask).not.toBe(0)
          expect(state.cands[cell]! & mask).toBe(mask)
          expect(mask & digitToBit(solution[cell]!)).toBe(0)
        }
        applyStep(state, step)
      }
      expect(state.values).toEqual(solution)
    },
  )
})

describe('TC-UNIT-04 등급과 예상 옹이', () => {
  const place = (technique: TechniqueCode, cell = 0): SolveStep => ({
    technique,
    cells: [cell],
    digits: 1,
    units: [],
    place: { cell, digit: 1 },
    eliminations: [],
  })
  const erase = (technique: TechniqueCode): SolveStep => ({
    technique,
    cells: [0, 1],
    digits: 1,
    units: [0],
    eliminations: [{ cell: 2, mask: 1 }],
  })

  it('등급은 경로에서 가장 어려운 기법의 Tier다', () => {
    for (const [technique, tier] of Object.entries(TIERS)) {
      if (!tier) continue
      const path = [place('FULL_HOUSE'), erase(technique as TechniqueCode), place('NAKED_SINGLE')]
      expect(rate(path).maxTier, technique).toBe(tier)
    }
  })

  it('Tier 4 이하의 기법은 아무리 많이 써도 마스터가 되지 않는다', () => {
    const round = [erase('XY_WING'), erase('X_WING'), place('NAKED_SINGLE')]
    expect(rate(Array.from({ length: 40 }, () => round).flat()).maxTier).toBe(4)
  })

  it('소거가 이어지면 옹이 하나이고, 사이에 숫자를 놓으면 나뉜다', () => {
    const a = place('NAKED_SINGLE')
    const x = erase('NAKED_PAIR')
    expect(rate([a, a]).knots).toBe(0)
    expect(rate([a, x, x, x, a]).knots).toBe(1)
    expect(rate([a, x, x, a, x, a]).knots).toBe(2)
    expect(rate([x, a, x, a]).knots).toBe(2)
  })

  it('마지막 옹이의 위치는 그 전에 놓은 칸의 비율이다', () => {
    const a = place('NAKED_SINGLE')
    const x = erase('NAKED_PAIR')
    expect(lastKnotAt(rate([a, a]))).toBe(0)
    expect(lastKnotAt(rate([a, x, a, x, x, a, a]))).toBe(0.5)
    expect(advancedSteps(rate([a, x, erase('POINTING_PAIR'), erase('X_WING')]))).toBe(2)
  })

  it('미완주와 이미 완성된 보드에는 등급을 주지 않는다', () => {
    const { puzzle } = generateClassic(freeSeed('classic', 'medium', 'check1'), 'medium')
    const givens = parseGrid(puzzle!.givens)!
    expect(solveLogically(givens, []).status).toBe('stuck')
    expect(solveLogically(givens, [])).not.toHaveProperty('rating')
    expect(solveLogically(countSolutions(givens).first)).toMatchObject({ rating: null })
  })
})

describe('TC-UNIT-14 생성 한도', () => {
  it('완성판 한도 안에서 찾지 못하면 문제 없이 끝난다', () => {
    // 이 시드의 첫 완성판에서는 마스터가 나오지 않는다.
    expect(generateClassic(freeSeed('classic', 'master', 'check1'), 'master', 1)).toEqual({
      puzzle: null,
      boards: 1,
    })
  })

  it('한도에 닿아도 후보가 있으면 그중에서 고른다', () => {
    const seed = freeSeed('classic', 'hard', 'check1')
    const full = generateClassic(seed, 'hard')
    const cut = generateClassic(seed, 'hard', full.boards - 1)
    expect(cut.boards).toBe(full.boards - 1)
    expect(cut.puzzle).not.toBeNull()
  })
})
