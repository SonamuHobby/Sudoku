import { describe, expect, it } from 'vitest'
import { pickPuzzle, PUZZLES } from '../../src/data/puzzles.ts'
import { digitToBit } from '../../src/engine/bitmask.ts'
import { legalCandidates, parseGrid } from '../../src/engine/board.ts'
import { solveExact } from '../../src/engine/exactSolver.ts'
import {
  applyStep,
  createState,
  logicalCandidates,
  replayPath,
  solveLogically,
} from '../../src/engine/logicalSolver.ts'
import { techniqueOf } from '../../src/engine/techniques/index.ts'
import type { Difficulty, SolveStep } from '../../src/engine/types.ts'

/** docs/03 3.2의 출제 조건: 단서 수, 최고 기법, Tier 3 이상 단계 수 */
const RULES: Record<Difficulty, { clues: [number, number]; tier: number; hard: [number, number] }> = {
  easy: { clues: [36, 40], tier: 1, hard: [0, 0] },
  medium: { clues: [30, 36], tier: 2, hard: [0, 0] },
  hard: { clues: [26, 32], tier: 3, hard: [2, 8] },
  expert: { clues: [24, 30], tier: 4, hard: [3, 14] },
  master: { clues: [22, 30], tier: 5, hard: [4, 30] },
}
const within = (x: number, [low, high]: [number, number]): boolean => x >= low && x <= high

describe('내장 문제 전수 검사', () => {
  it('등급마다 12개이고 서로 다르다', () => {
    for (const difficulty of Object.keys(RULES)) {
      expect(PUZZLES.filter(p => p.difficulty === difficulty)).toHaveLength(12)
    }
    expect(new Set(PUZZLES.map(p => p.givens)).size).toBe(PUZZLES.length)
    expect(new Set(PUZZLES.map(p => p.id)).size).toBe(PUZZLES.length)
  })

  it.each(PUZZLES)('$id 유일해, 논리 완주, 등급 조건, 대칭, 옹이 수', puzzle => {
    const givens = parseGrid(puzzle.givens)!
    const exact = solveExact(givens)
    const logical = solveLogically(givens)
    if (exact.status !== 'unique' || logical.status !== 'solved') throw new Error('풀 수 없는 문제')
    expect(logical.values).toEqual(exact.solution)

    const rating = logical.rating!
    const rule = RULES[puzzle.difficulty]
    expect(within(givens.filter(Boolean).length, rule.clues)).toBe(true)
    expect(rating.maxTier).toBe(rule.tier)
    const hard = rating.path.filter(step => techniqueOf(step.technique).tier >= 3).length
    expect(within(hard, rule.hard)).toBe(true)
    expect(rating.knots).toBe(puzzle.knots)
    givens.forEach((value, cell) => expect(!!value).toBe(!!givens[80 - cell]))

    // G1: 저장한 형태의 풀이를 처음부터 재생하면 유일한 해답에 도달한다.
    const stored = JSON.parse(JSON.stringify(rating.path)) as SolveStep[]
    expect(replayPath(givens, stored)).toEqual(exact.solution)
  })

  it('각 단계는 실제로 진행되고 해답 후보를 지우지 않는다', () => {
    for (const puzzle of PUZZLES) {
      const givens = parseGrid(puzzle.givens)!
      const logical = solveLogically(givens)
      if (logical.status !== 'solved') throw new Error(puzzle.id)
      const state = createState(givens)
      for (const step of logical.rating!.path) {
        expect(!!step.place || step.eliminations.length > 0).toBe(true)
        if (step.place) expect(step.place.digit).toBe(logical.values[step.place.cell])
        for (const { cell, mask } of step.eliminations) {
          expect(state.cands[cell]! & mask).toBe(mask)
          expect(mask & digitToBit(logical.values[cell]!)).toBe(0)
        }
        applyStep(state, step)
      }
    }
  })
})

describe('논리 풀이의 실패와 재생', () => {
  const master = PUZZLES.find(p => p.difficulty === 'master')!
  const givens = parseGrid(master.givens)!

  it('필요한 기법이 없으면 임의로 채우지 않고 막힌 상태를 돌려준다', () => {
    const singles = ['FULL_HOUSE', 'HIDDEN_SINGLE_BOX', 'NAKED_SINGLE'] as const
    const result = solveLogically(givens, singles.map(techniqueOf))
    expect(result.status).toBe('stuck')
    expect(result.values).toContain(0)
  })

  it('이미 완성된 입력에는 등급이 없다', () => {
    const exact = solveExact(givens)
    if (exact.status !== 'unique') throw new Error()
    expect(solveLogically(exact.solution)).toMatchObject({ status: 'solved', rating: null })
  })

  it('근거가 맞지 않는 풀이는 재생하지 않는다', () => {
    const logical = solveLogically(givens)
    if (logical.status !== 'solved') throw new Error()
    const [first, ...rest] = logical.rating!.path
    const broken = { ...first!, cells: first!.cells.map(cell => (cell + 1) % 81) }
    expect(replayPath(givens, [broken, ...rest])).toBeNull()
  })
})

describe('TC-UNIT-13 후보 상태', () => {
  it('검증된 소거만 누적하고, 근거가 사라지면 후보를 되살린다', () => {
    let compared = 0
    let dropped = 0
    for (const puzzle of PUZZLES.filter(p => p.difficulty === 'master')) {
      const givens = parseGrid(puzzle.givens)!
      const logical = solveLogically(givens)
      if (logical.status !== 'solved') throw new Error(puzzle.id)
      const path = logical.rating!.path
      const from = path.findIndex(step => !step.place)
      const to = path.findIndex((step, i) => i > from && step.place)
      const state = createState(givens)
      path.slice(0, from).forEach(step => applyStep(state, step))
      const values = [...state.values]
      const steps = path.slice(from, to)
      steps.forEach(step => applyStep(state, step))

      // 이어진 소거는 풀이기의 후보와 같다.
      const all = logicalCandidates(values, steps)
      expect(all.cands).toEqual(state.cands)
      expect(all.applied).toHaveLength(steps.length)
      compared++

      // 앞의 근거를 빼면 그 근거로 지운 후보가 돌아오고, 해답 후보는 언제나 남는다.
      const less = logicalCandidates(values, steps.slice(1))
      less.cands.forEach((mask, cell) => {
        expect(mask & all.cands[cell]!).toBe(all.cands[cell])
        if (!values[cell]) expect(mask & digitToBit(logical.values[cell]!)).not.toBe(0)
      })
      const { cell, mask } = steps[0]!.eliminations[0]!
      if (less.cands[cell]! & mask) dropped++

      // 소거 목록이 비면 규칙만으로 계산한 후보와 같다.
      expect(logicalCandidates(values, []).cands).toEqual(legalCandidates(values))
    }
    expect(compared).toBe(12)
    expect(dropped).toBeGreaterThan(0)
  })

  it('숫자를 지우거나 바꾸면 성립하지 않는 근거를 적용하지 않는다', () => {
    for (const puzzle of PUZZLES.filter(p => p.difficulty === 'expert')) {
      const givens = parseGrid(puzzle.givens)!
      const logical = solveLogically(givens)
      if (logical.status !== 'solved') throw new Error(puzzle.id)
      const path = logical.rating!.path
      const steps = path.filter(step => !step.place)
      // 놓은 숫자를 모두 지운 상태에서도 남은 소거가 해답 후보를 지우지 않는다.
      const { cands, applied } = logicalCandidates(givens, steps)
      expect(applied.length).toBeLessThanOrEqual(steps.length)
      cands.forEach((mask, cell) => {
        if (!givens[cell]) expect(mask & digitToBit(logical.values[cell]!)).not.toBe(0)
      })
    }
  })
})

describe('문제 고르기', () => {
  it('풀지 않은 문제를 먼저, 다 풀었으면 가장 오래된 문제를 고른다', () => {
    const list = PUZZLES.filter(p => p.difficulty === 'easy').map(p => p.id)
    expect(pickPuzzle('easy', []).id).toBe(list[0])
    expect(pickPuzzle('easy', [list[0]!]).id).toBe(list[1])
    expect(pickPuzzle('easy', [...list].reverse()).id).toBe(list[0])
    expect(pickPuzzle('easy', list).id).toBe(list.at(-1))
  })
})
