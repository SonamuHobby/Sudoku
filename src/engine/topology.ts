import type { Cage, VariantPayload } from './types.ts'

export const rowOf = (cell: number): number => Math.floor(cell / 9)
export const colOf = (cell: number): number => cell % 9
export const boxOf = (cell: number): number =>
  Math.floor(rowOf(cell) / 3) * 3 + Math.floor(colOf(cell) / 3)

const cellsWhere = (of: (cell: number) => number, index: number): number[] =>
  Array.from({ length: 81 }, (_, cell) => cell).filter(cell => of(cell) === index)

const NINE = [0, 1, 2, 3, 4, 5, 6, 7, 8]
export const ROWS: readonly (readonly number[])[] = NINE.map(i => cellsWhere(rowOf, i))
export const COLS: readonly (readonly number[])[] = NINE.map(i => cellsWhere(colOf, i))
export const BOXES: readonly (readonly number[])[] = NINE.map(i => cellsWhere(boxOf, i))

/** 0~8 행, 9~17 열, 18~26 박스 */
export const UNITS: readonly (readonly number[])[] = [...ROWS, ...COLS, ...BOXES]

export const unitsOf = (cell: number): [number, number, number] => [
  rowOf(cell),
  9 + colOf(cell),
  18 + boxOf(cell),
]

export const PEERS: readonly (readonly number[])[] = Array.from({ length: 81 }, (_, cell) =>
  [...new Set(unitsOf(cell).flatMap(unit => UNITS[unit]!))]
    .filter(other => other !== cell)
    .sort((a, b) => a - b),
)

const SEES = PEERS.map(peers => {
  const row = new Uint8Array(81)
  for (const peer of peers) row[peer] = 1
  return row
})

export const sees = (a: number, b: number): boolean => SEES[a]![b] === 1

/** 주대각선 ↘, 부대각선 ↙ */
export const DIAGONALS: readonly (readonly number[])[] = [
  NINE.map(i => i * 10),
  NINE.map(i => 8 + i * 8),
]

/** 한 판에 적용되는 규칙. 엔진 함수는 모두 이 값을 받고, 생략하면 클래식이다. */
export interface Rules {
  kind: 'classic' | VariantPayload['kind']
  /** 1~9가 한 번씩 들어가는 유닛. 0~26은 언제나 행, 열, 박스이고 27, 28은 대각선이다 */
  units: readonly (readonly number[])[]
  /** 칸마다 속한 유닛 번호 */
  unitsOf: readonly (readonly number[])[]
  /** 같은 숫자가 들어갈 수 없는 칸. 케이지를 함께 쓰는 칸도 들어간다 */
  peers: readonly (readonly number[])[]
  sees(a: number, b: number): boolean
  cages: readonly Cage[]
  /** 칸이 속한 케이지의 cages 인덱스. 없으면 -1 */
  cageOf: readonly number[]
}

function buildRules(
  kind: Rules['kind'],
  units: readonly (readonly number[])[],
  cages: readonly Cage[],
): Rules {
  const cells = Array.from({ length: 81 }, (_, cell) => cell)
  const groups = [...units, ...cages.map(cage => cage.cells)]
  const peers = cells.map(cell =>
    [...new Set(groups.filter(group => group.includes(cell)).flat())]
      .filter(other => other !== cell)
      .sort((a, b) => a - b),
  )
  const table = peers.map(list => {
    const row = new Uint8Array(81)
    for (const peer of list) row[peer] = 1
    return row
  })
  return {
    kind,
    units,
    unitsOf: cells.map(cell => units.flatMap((unit, i) => (unit.includes(cell) ? [i] : []))),
    peers,
    sees: (a, b) => table[a]![b] === 1,
    cages,
    cageOf: cells.map(cell => cages.findIndex(cage => cage.cells.includes(cell))),
  }
}

export const CLASSIC: Rules = buildRules('classic', UNITS, [])
export const DIAGONAL: Rules = buildRules('diagonal', [...UNITS, ...DIAGONALS], [])

export function rulesFor(variant?: VariantPayload): Rules {
  if (!variant) return CLASSIC
  return variant.kind === 'diagonal' ? DIAGONAL : buildRules('killer', UNITS, variant.cages)
}
