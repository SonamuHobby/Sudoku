import type { Rules } from '../../engine/topology.ts'

/** 대각선 판에서 이 칸을 지나는 규칙선. 비트 1은 왼쪽 위에서, 2는 오른쪽 위에서 내려간다. */
export const diagonalOf = (cell: number, rules: Rules): number =>
  rules.kind !== 'diagonal'
    ? 0
    : (rules.units[27]!.includes(cell) ? 1 : 0) | (rules.units[28]!.includes(cell) ? 2 : 0)

/** 그림으로만 보이는 규칙을 칸 이름에 넣을 글. 예: 3칸의 합 15 */
export function ruleText(cell: number, rules: Rules): string {
  const cage = rules.cages[rules.cageOf[cell]!]
  if (cage) return `${cage.cells.length}칸의 합 ${cage.sum}`
  return diagonalOf(cell, rules) ? '대각선' : ''
}
