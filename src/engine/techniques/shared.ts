import type { Rules } from '../topology.ts'
import type { Candidates, Elimination, SolveStep } from '../types.ts'

export interface LogicState {
  values: number[]
  cands: Candidates
  rules: Rules
}

/** 성립하는 단계를 정해진 순서로 하나씩 내놓는다. 실제로 진행되는 단계만 내놓는다. */
export type Finder = (state: LogicState) => Generator<SolveStep, void>

/** cells에서 mask 가운데 실제로 남아 있는 후보만 소거 대상으로 모은다. */
export function eliminationsIn(
  cands: Candidates,
  cells: Iterable<number>,
  mask: number,
): Elimination[] {
  const list: Elimination[] = []
  for (const cell of cells) {
    const hit = cands[cell]! & mask
    if (hit) list.push({ cell, mask: hit })
  }
  return list
}

/** unit에서 숫자 비트를 후보로 가진 칸들 */
export const cellsWith = (cands: Candidates, unit: readonly number[], bit: number): number[] =>
  unit.filter(cell => cands[cell]! & bit)

const combine = (n: number, k: number): number[][] => {
  const list: number[][] = []
  const pick = (from: number, chosen: number[]): void => {
    if (chosen.length === k) {
      list.push(chosen)
      return
    }
    for (let i = from; i < n; i++) pick(i + 1, [...chosen, i])
  }
  pick(0, [])
  return list
}

/** COMBINATIONS[n][k]: 0..n-1에서 k개를 고르는 조합 */
export const COMBINATIONS: readonly (readonly number[][])[][] = Array.from({ length: 10 }, (_, n) =>
  Array.from({ length: 5 }, (_, k) => (k >= 2 ? combine(n, k) : [])),
)
