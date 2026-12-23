import { ALL_DIGITS, digitToBit } from './bitmask.ts'
import { CLASSIC, type Rules } from './topology.ts'
import type { Candidates, Values } from './types.ts'

/** 81자 문자열을 숫자 배열로 바꾼다. 형식이 틀리면 null. */
export function parseGrid(text: string): number[] | null {
  return /^[0-9]{81}$/.test(text) ? Array.from(text, Number) : null
}

export const formatGrid = (values: Values): string => values.join('')

/** 현재 숫자와 규칙만으로 계산한 허용 후보. 사용자의 메모는 쓰지 않는다. */
export function legalCandidates(values: Values, rules: Rules = CLASSIC): Candidates {
  return values.map((value, cell) => {
    if (value) return 0
    let mask = ALL_DIGITS
    for (const peer of rules.peers[cell]!) if (values[peer]) mask &= ~digitToBit(values[peer]!)
    return mask
  })
}

/** 같은 유닛이나 케이지에 같은 숫자가 있는 칸 */
export function conflictCells(values: Values, rules: Rules = CLASSIC): Set<number> {
  const conflicts = new Set<number>()
  for (let cell = 0; cell < 81; cell++) {
    const value = values[cell]
    if (value && rules.peers[cell]!.some(peer => values[peer] === value)) conflicts.add(cell)
  }
  return conflicts
}

/** 모든 유닛에 1~9가 한 번씩 있고, 케이지의 합이 맞고, 초기 숫자가 그대로인지 확인한다. */
export function isSolved(givens: Values, values: Values, rules: Rules = CLASSIC): boolean {
  return (
    values.length === 81 &&
    givens.every((given, cell) => !given || given === values[cell]) &&
    rules.units.every(unit => {
      let mask = 0
      for (const cell of unit) if (values[cell]) mask |= digitToBit(values[cell]!)
      return mask === ALL_DIGITS
    }) &&
    rules.cages.every(
      ({ sum, cells }) =>
        cells.reduce((total, cell) => total + values[cell]!, 0) === sum &&
        new Set(cells.map(cell => values[cell])).size === cells.length,
    )
  )
}
