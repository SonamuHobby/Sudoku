import { digitToBit } from './bitmask.ts'
import { legalCandidates } from './board.ts'
import { type LogicState, type Technique, techniqueOf, techniquesFor } from './techniques/index.ts'
import { CLASSIC, type Rules } from './topology.ts'
import type { Candidates, Rating, SolveStep, Tier, Values } from './types.ts'

export const createState = (values: Values, rules: Rules = CLASSIC): LogicState => ({
  values: [...values],
  cands: legalCandidates(values, rules),
  rules,
})

/** 가장 쉬운 기법부터 찾아 처음 성립한 단계 */
export function nextStep(
  state: LogicState,
  techniques: readonly Technique[] = techniquesFor(state.rules),
): SolveStep | null {
  for (const technique of techniques) {
    const found = technique.find(state).next()
    if (!found.done) return found.value
  }
  return null
}

export function applyStep(state: LogicState, step: SolveStep): void {
  if (step.place) {
    const { cell, digit } = step.place
    state.values[cell] = digit
    state.cands[cell] = 0
    for (const peer of state.rules.peers[cell]!) state.cands[peer]! &= ~digitToBit(digit)
  }
  for (const { cell, mask } of step.eliminations) state.cands[cell]! &= ~mask
}

export type LogicalResult =
  | { status: 'solved'; values: number[]; rating: Rating | null }
  | { status: 'stuck'; values: number[]; cands: Candidates; path: SolveStep[] }

/**
 * 해답을 쓰지 않고 지원 기법만으로 끝까지 푼다. 이미 완성된 보드에는 등급이 없다.
 * techniques를 생략하면 규칙에 맞는 기법을 모두 쓴다.
 */
export function solveLogically(
  givens: Values,
  techniques?: readonly Technique[],
  rules: Rules = CLASSIC,
): LogicalResult {
  const state = createState(givens, rules)
  const path: SolveStep[] = []
  while (state.values.includes(0)) {
    const step = nextStep(state, techniques)
    if (!step) return { status: 'stuck', values: state.values, cands: state.cands, path }
    applyStep(state, step)
    path.push(step)
  }
  return { status: 'solved', values: state.values, rating: path.length ? rate(path) : null }
}

/** 옹이로 세는 소거. 킬러의 케이지 합은 거의 매 수마다 나오는 기본 계산이라 세지 않는다. */
export const isKnotStep = (step: SolveStep): boolean =>
  !step.place && step.technique !== 'CAGE_SUM'

/** 등급은 경로에서 가장 어려운 기법, 옹이는 소거가 이어진 구간의 수 */
export function rate(path: SolveStep[]): Rating {
  let maxTier: Tier = 1
  let knots = 0
  let inKnot = false
  for (const step of path) {
    const { tier } = techniqueOf(step.technique)
    if (tier > maxTier) maxTier = tier
    if (step.place) inKnot = false
    else if (isKnotStep(step) && !inKnot) {
      inKnot = true
      knots++
    }
  }
  return { version: 'v1', maxTier, knots, path }
}

const sameList = (a: readonly number[], b: readonly number[]): boolean =>
  a.length === b.length && a.every((x, i) => x === b[i])

/** 현재 상태에서 같은 근거의 단계가 다시 성립하면 그 단계를 돌려준다. */
export function findSameStep(state: LogicState, step: SolveStep): SolveStep | null {
  for (const found of techniqueOf(step.technique).find(state)) {
    if (
      found.digits === step.digits &&
      sameList(found.cells, step.cells) &&
      sameList(found.units, step.units) &&
      found.place?.cell === step.place?.cell
    ) {
      return found
    }
  }
  return null
}

/** 저장된 풀이를 처음부터 재생한다. 근거가 성립하지 않는 단계가 있으면 null. */
export function replayPath(
  givens: Values,
  path: readonly SolveStep[],
  rules: Rules = CLASSIC,
): number[] | null {
  const state = createState(givens, rules)
  for (const step of path) {
    if (!findSameStep(state, step)) return null
    applyStep(state, step)
  }
  return state.values
}

/**
 * 현재 숫자로 계산한 허용 후보에 검증된 소거를 순서대로 적용한다.
 * 근거가 더는 성립하지 않는 소거는 건너뛴다. 저장된 목록 자체는 바꾸지 않는다.
 */
export function logicalCandidates(
  values: Values,
  eliminationSteps: readonly SolveStep[],
  rules: Rules = CLASSIC,
): { cands: Candidates; applied: SolveStep[] } {
  const state = createState(values, rules)
  const applied: SolveStep[] = []
  for (const step of eliminationSteps) {
    const found = findSameStep(state, step)
    if (!found) continue
    const proven = new Map(step.eliminations.map(({ cell, mask }) => [cell, mask]))
    const eliminations = found.eliminations.flatMap(({ cell, mask }) => {
      const both = mask & (proven.get(cell) ?? 0)
      return both ? [{ cell, mask: both }] : []
    })
    if (!eliminations.length) continue
    applyStep(state, { ...found, eliminations })
    applied.push(step)
  }
  return { cands: state.cands, applied }
}
