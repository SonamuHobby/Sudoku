import { describe, expect, it } from 'vitest'
import { PUZZLES } from '../../src/data/puzzles.ts'
import { digitsFromMask, digitToBit } from '../../src/engine/bitmask.ts'
import { formatGrid, parseGrid } from '../../src/engine/board.ts'
import { applyStep, createState, solveLogically } from '../../src/engine/logicalSolver.ts'
import { type Drill, drillState, judgeDrill } from '../../src/engine/practice.ts'
import { type LogicState, techniqueOf } from '../../src/engine/techniques/index.ts'
import type { Elimination, SolveStep, TechniqueCode } from '../../src/engine/types.ts'

const drillOf = (technique: TechniqueCode, { values, cands }: LogicState): Drill => ({
  id: `t:${technique}`,
  technique,
  values: formatGrid(values),
  cands: cands.map(mask => mask.toString(16).padStart(3, '0')).join(''),
})

/** 내장 문제의 표준 풀이에서 각 기법이 쓰인 순간들 */
const MOMENTS: { drill: Drill; steps: SolveStep[]; solution: number[] }[] = PUZZLES.flatMap(
  ({ givens: text }) => {
    const givens = parseGrid(text)!
    const logical = solveLogically(givens)
    if (logical.status !== 'solved') throw new Error()
    const state = createState(givens)
    return logical.rating!.path.map(step => {
      const steps = [...techniqueOf(step.technique).find(state)]
      const drill = drillOf(step.technique, state)
      applyStep(state, step)
      return { drill, steps, solution: logical.values }
    })
  },
)
const PLACING = MOMENTS.filter(({ steps }) => steps[0]!.place)
const REMOVING = MOMENTS.filter(({ steps }) => !steps[0]!.place)

const contains = (outer: readonly Elimination[], inner: readonly Elimination[]): boolean =>
  inner.every(({ cell, mask }) => {
    const picked = outer.filter(o => o.cell === cell).reduce((all, o) => all | o.mask, 0)
    return !(mask & ~picked)
  })

describe('한 수 연습 채점', () => {
  it('저장한 형태에서 상태를 그대로 되살리고, 형식이 틀리면 거부한다', () => {
    const state = createState(parseGrid(PUZZLES[0]!.givens)!)
    const drill = drillOf('NAKED_SINGLE', state)
    expect(drill.cands).toHaveLength(243)
    const restored = drillState(drill)
    expect(restored.values).toEqual(state.values)
    expect(restored.cands).toEqual(state.cands)
    expect(() => drillState({ ...drill, cands: drill.cands.slice(1) })).toThrow()
    expect(() => drillState({ ...drill, values: 'x'.repeat(81) })).toThrow()
  })

  it('숫자 놓기: 그 기법으로 정해지는 칸이면 예와 달라도 정답이고, 아니면 근거를 알려 준다', () => {
    let others = 0
    for (const { drill, steps } of PLACING) {
      for (const step of steps) {
        const verdict = judgeDrill(drill, step.place!)
        expect(verdict.status).toBe('correct')
        expect(verdict.message).toContain(String(step.place!.digit))
      }
      if (steps.length > 1) others++

      const { cell, digit } = steps[0]!.place!
      const wrong = judgeDrill(drill, { cell, digit: (digit % 9) + 1 })
      if (wrong.status !== 'wrong') throw new Error(wrong.status)
      expect(wrong.step).toEqual(steps[0])
      expect(wrong.message).toContain(String(digit))
    }
    expect(others).toBeGreaterThan(100)
  })

  it('숫자가 맞아도 묻는 기법으로 정해지는 칸이 아니면 정답으로 세지 않는다', () => {
    const { drill, steps, solution } = PLACING.find(
      m => m.drill.technique === 'FULL_HOUSE' && m.drill.values.split('0').length > 20,
    )!
    const cell = [...drill.values].findIndex(
      (value, i) => value === '0' && !steps.some(step => step.place!.cell === i),
    )
    expect(judgeDrill(drill, { cell, digit: solution[cell]! }).status).toBe('wrong')
  })

  it('후보 지우기: 전부 고르면 정답, 일부면 부분, 하나라도 아니면 오답', () => {
    let partials = 0
    for (const { drill, steps, solution } of REMOVING) {
      for (const { eliminations } of steps) {
        expect(judgeDrill(drill, eliminations).status).toBe('correct')
        const singles = eliminations.flatMap(({ cell, mask }) =>
          digitsFromMask(mask).map(digit => ({ cell, mask: digitToBit(digit) })),
        )
        expect(judgeDrill(drill, singles.reverse()).status).toBe('correct')

        const some = singles.slice(1)
        if (some.length && !steps.some(other => contains(some, other.eliminations))) {
          partials++
          const verdict = judgeDrill(drill, some)
          expect(verdict.status).toBe('partial')
          expect(verdict.message).not.toMatch(/\d/)
        }
        const cell = eliminations[0]!.cell
        const answer = { cell, mask: digitToBit(solution[cell]!) }
        const wrong = judgeDrill(drill, [...eliminations, answer])
        if (wrong.status !== 'wrong') throw new Error(wrong.status)
        expect(wrong.message).toContain('지울 수 있습니다')
      }
      expect(judgeDrill(drill, []).status).toBe('partial')
    }
    expect(partials).toBeGreaterThan(50)
  })

  it('제시한 예와 다른 올바른 패턴과, 두 패턴을 함께 고른 답도 정답이다', () => {
    let others = 0
    for (const { drill, steps } of REMOVING) {
      const [first, ...rest] = steps
      const other = rest.find(step => !contains(first!.eliminations, step.eliminations))
      if (!other) continue
      others++
      const verdict = judgeDrill(drill, other.eliminations)
      if (verdict.status !== 'correct') throw new Error(verdict.status)
      expect(contains(other.eliminations, verdict.step.eliminations)).toBe(true)
      const both = [...first!.eliminations, ...other.eliminations]
      expect(judgeDrill(drill, both).status).toBe('correct')
    }
    expect(others).toBeGreaterThan(20)
  })

  it('놓기 문제에 지우기로, 지우기 문제에 놓기로 답하면 정답이 아니다', () => {
    const [placing, removing] = [PLACING[0]!, REMOVING[0]!]
    expect(judgeDrill(placing.drill, [{ cell: 0, mask: 1 }]).status).toBe('wrong')
    expect(judgeDrill(placing.drill, []).status).not.toBe('correct')
    const { cell } = removing.steps[0]!.eliminations[0]!
    const digit = removing.solution[cell]!
    expect(judgeDrill(removing.drill, { cell, digit }).status).toBe('wrong')
  })

  it('기법이 성립하지 않는 문제는 채점하지 않고 알린다', () => {
    const solved = createState(REMOVING[0]!.solution)
    expect(() => judgeDrill(drillOf('SWORDFISH', solved), [])).toThrow()
  })
})
