import { parseGrid } from './board.ts'
import { explainStep } from './explain.ts'
import { type LogicState, techniqueOf } from './techniques/index.ts'
import { rulesFor } from './topology.ts'
import type { Elimination, SolveStep, TechniqueCode, VariantPayload } from './types.ts'

/** 한 수 연습 문제. 어떤 기법이 처음 필요한 순간의 보드다. */
export interface Drill {
  id: string
  technique: TechniqueCode
  values: string
  /** 81칸 후보, 칸마다 16진수 3자리 */
  cands: string
  /** 도감의 킬러 기법 예시에만 있다 */
  variant?: VariantPayload
}

/** 숫자를 놓는 답 또는 지울 후보를 고른 답 */
export type DrillAnswer = { cell: number; digit: number } | Elimination[]

/** step은 맞힌 근거이고, 틀렸을 때는 이 상태에서 찾을 수 있는 근거의 예다. */
export type DrillVerdict =
  | { status: 'correct'; step: SolveStep; message: string }
  /** 고른 것은 맞지만 같은 근거로 지울 후보가 더 있다 */
  | { status: 'partial'; message: string }
  | { status: 'wrong'; step: SolveStep; message: string }

export function drillState({ id, values, cands, variant }: Drill): LogicState {
  const grid = parseGrid(values)
  if (!grid || !/^[0-9a-f]{243}$/i.test(cands)) throw new Error(`연습 문제 형식 오류: ${id}`)
  return {
    values: grid,
    cands: grid.map((_, cell) => parseInt(cands.slice(cell * 3, cell * 3 + 3), 16)),
    rules: rulesFor(variant),
  }
}

const maskAt = (list: readonly Elimination[], cell: number): number =>
  list.reduce((mask, target) => (target.cell === cell ? mask | target.mask : mask), 0)

/** 같은 상태에서 그 기법으로 성립하는 근거를 모두 확인한다. 어느 근거로 풀었든 맞으면 정답이다. */
export function judgeDrill(drill: Drill, answer: DrillAnswer): DrillVerdict {
  const state = drillState(drill)
  const steps = [...techniqueOf(drill.technique).find(state)]
  if (!steps.length) throw new Error(`기법이 성립하지 않는 연습 문제: ${drill.id}`)

  const correct = (step: SolveStep): DrillVerdict => ({
    status: 'correct',
    step,
    message: explainStep(step, state),
  })
  if (Array.isArray(answer)) {
    const known = (target: Elimination): boolean =>
      !(target.mask & ~steps.reduce((mask, s) => mask | maskAt(s.eliminations, target.cell), 0))
    if (answer.every(known)) {
      const complete = steps.find(
        ({ eliminations }) =>
          eliminations.length > 0 &&
          eliminations.every(({ cell, mask }) => !(mask & ~maskAt(answer, cell))),
      )
      if (complete) return correct(complete)
      return {
        status: 'partial',
        message: answer.length
          ? '고른 후보는 모두 지울 수 있습니다. 같은 근거로 지울 수 있는 후보가 더 있습니다.'
          : '지울 후보를 골라 주세요.',
      }
    }
  } else {
    const placed = steps.find(
      ({ place }) => place?.cell === answer.cell && place.digit === answer.digit,
    )
    if (placed) return correct(placed)
  }
  const example = steps[0]!
  return { status: 'wrong', step: example, message: explainStep(example, state) }
}
