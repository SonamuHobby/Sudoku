import { describe, expect, it } from 'vitest'
import { ALL_DIGITS, digitToBit } from '../../src/engine/bitmask.ts'
import { parseGrid } from '../../src/engine/board.ts'
import type { LogicState } from '../../src/engine/techniques/index.ts'
import { TECHNIQUES, techniqueOf } from '../../src/engine/techniques/index.ts'
import { CLASSIC, UNITS } from '../../src/engine/topology.ts'
import type { TechniqueCode } from '../../src/engine/types.ts'

/** 모든 칸이 비어 있고 후보가 전부 열린 상태에서 필요한 곳만 바꾼다. */
class Setup {
  state: LogicState = {
    values: Array(81).fill(0),
    cands: Array(81).fill(ALL_DIGITS),
    rules: CLASSIC,
  }

  cell(cell: number, ...digits: number[]): this {
    this.state.cands[cell] = digits.reduce((mask, d) => mask | digitToBit(d), 0)
    return this
  }

  /** 유닛에서 digit의 자리를 spots로 제한한다. */
  only(unit: number, digit: number, ...spots: number[]): this {
    for (const cell of UNITS[unit]!) {
      if (!spots.includes(cell)) this.state.cands[cell]! &= ~digitToBit(digit)
    }
    return this
  }
}

const row = (r: number): number => r - 1
const col = (c: number): number => 8 + c
const box = (b: number): number => 17 + b
/** 1행 1열부터 세는 칸 번호 */
const at = (r: number, c: number): number => (r - 1) * 9 + c - 1

const removes = (code: TechniqueCode, { state }: Setup, cell: number, digit: number): boolean =>
  [...techniqueOf(code).find(state)].some(step =>
    step.eliminations.some(e => e.cell === cell && e.mask & digitToBit(digit)),
  )
const places = (code: TechniqueCode, { state }: Setup, cell: number, digit: number): boolean =>
  [...techniqueOf(code).find(state)].some(
    step => step.place?.cell === cell && step.place.digit === digit,
  )

const SOLVED = parseGrid(
  '671235498328497165459618372167942853832576914594183627913724586745869231286351749',
)!
const solvedExcept = (...blanks: number[]): Setup => {
  const setup = new Setup()
  setup.state.values = SOLVED.map((v, cell) => (blanks.includes(cell) ? 0 : v))
  setup.state.cands = SOLVED.map((v, cell) => (blanks.includes(cell) ? digitToBit(v) : 0))
  return setup
}

type Case = [name: string, holds: boolean, broken: boolean]

/** 기법마다 성립하는 예와 조건 하나만 깨뜨린 예 */
const CASES: Record<Exclude<TechniqueCode, 'CAGE_SUM' | 'CAGE_45'>, () => Case[]> = {
  FULL_HOUSE: () => [
    [
      '유닛에 빈칸이 하나',
      places('FULL_HOUSE', solvedExcept(at(1, 1)), at(1, 1), 6),
      places('FULL_HOUSE', solvedExcept(at(1, 1), at(1, 2), at(2, 1)), at(1, 1), 6),
    ],
  ],
  HIDDEN_SINGLE_BOX: () => [
    [
      '박스에서 자리가 하나',
      places('HIDDEN_SINGLE_BOX', new Setup().only(box(1), 5, at(1, 1)), at(1, 1), 5),
      places('HIDDEN_SINGLE_BOX', new Setup().only(box(1), 5, at(1, 1), at(3, 3)), at(1, 1), 5),
    ],
  ],
  NAKED_SINGLE: () => [
    [
      '칸에 후보가 하나',
      places('NAKED_SINGLE', new Setup().cell(at(5, 5), 7), at(5, 5), 7),
      places('NAKED_SINGLE', new Setup().cell(at(5, 5), 7, 8), at(5, 5), 7),
    ],
  ],
  HIDDEN_SINGLE_LINE: () => [
    [
      '행에서 자리가 하나',
      places('HIDDEN_SINGLE_LINE', new Setup().only(row(4), 5, at(4, 2)), at(4, 2), 5),
      places('HIDDEN_SINGLE_LINE', new Setup().only(row(4), 5, at(4, 2), at(4, 9)), at(4, 2), 5),
    ],
    [
      '열에서 자리가 하나',
      places('HIDDEN_SINGLE_LINE', new Setup().only(col(3), 5, at(7, 3)), at(7, 3), 5),
      places('HIDDEN_SINGLE_LINE', new Setup().only(col(3), 5, at(7, 3), at(1, 3)), at(7, 3), 5),
    ],
  ],
  POINTING_PAIR: () => [
    [
      '박스 안 두 칸이 같은 행',
      removes('POINTING_PAIR', new Setup().only(box(1), 5, at(1, 1), at(1, 2)), at(1, 9), 5),
      removes(
        'POINTING_PAIR',
        new Setup().only(box(1), 5, at(1, 1), at(1, 2), at(2, 1)),
        at(1, 9),
        5,
      ),
    ],
    [
      '박스 안 세 칸이 같은 열',
      removes(
        'POINTING_PAIR',
        new Setup().only(box(1), 5, at(1, 1), at(2, 1), at(3, 1)),
        at(9, 1),
        5,
      ),
      removes(
        'POINTING_PAIR',
        new Setup().only(box(1), 5, at(1, 1), at(2, 1), at(3, 2)),
        at(9, 1),
        5,
      ),
    ],
  ],
  BOX_LINE_REDUCTION: () => [
    [
      '행의 후보가 한 박스에만',
      removes('BOX_LINE_REDUCTION', new Setup().only(row(1), 5, at(1, 1), at(1, 3)), at(3, 2), 5),
      removes(
        'BOX_LINE_REDUCTION',
        new Setup().only(row(1), 5, at(1, 1), at(1, 3), at(1, 9)),
        at(3, 2),
        5,
      ),
    ],
  ],
  NAKED_PAIR: () => [
    [
      '두 칸이 같은 두 후보',
      removes('NAKED_PAIR', new Setup().cell(at(1, 1), 1, 2).cell(at(1, 6), 1, 2), at(1, 9), 1),
      removes('NAKED_PAIR', new Setup().cell(at(1, 1), 1, 2).cell(at(1, 6), 1, 3), at(1, 9), 1),
    ],
  ],
  HIDDEN_PAIR: () => [
    [
      '두 숫자의 자리가 같은 두 칸',
      removes(
        'HIDDEN_PAIR',
        new Setup().only(row(1), 1, at(1, 1), at(1, 6)).only(row(1), 2, at(1, 1), at(1, 6)),
        at(1, 1),
        9,
      ),
      removes(
        'HIDDEN_PAIR',
        new Setup()
          .only(row(1), 1, at(1, 1), at(1, 6))
          .only(row(1), 2, at(1, 1), at(1, 6), at(1, 9)),
        at(1, 1),
        9,
      ),
    ],
  ],
  NAKED_TRIPLE: () => [
    [
      '세 칸의 후보 합이 셋',
      removes(
        'NAKED_TRIPLE',
        new Setup().cell(at(1, 1), 1, 2).cell(at(1, 5), 2, 3).cell(at(1, 8), 1, 3),
        at(1, 9),
        1,
      ),
      removes(
        'NAKED_TRIPLE',
        new Setup().cell(at(1, 1), 1, 2).cell(at(1, 5), 2, 3).cell(at(1, 8), 1, 4),
        at(1, 9),
        1,
      ),
    ],
  ],
  HIDDEN_TRIPLE: () => [
    [
      '세 숫자의 자리가 같은 세 칸',
      removes(
        'HIDDEN_TRIPLE',
        new Setup()
          .only(row(1), 1, at(1, 1), at(1, 5))
          .only(row(1), 2, at(1, 5), at(1, 9))
          .only(row(1), 3, at(1, 1), at(1, 9)),
        at(1, 5),
        9,
      ),
      removes(
        'HIDDEN_TRIPLE',
        new Setup()
          .only(row(1), 1, at(1, 1), at(1, 5))
          .only(row(1), 2, at(1, 5), at(1, 9))
          .only(row(1), 3, at(1, 1), at(1, 9), at(1, 7)),
        at(1, 5),
        9,
      ),
    ],
  ],
  NAKED_QUAD: () => [
    [
      '네 칸의 후보 합이 넷',
      removes(
        'NAKED_QUAD',
        new Setup()
          .cell(at(1, 1), 1, 2)
          .cell(at(1, 3), 2, 3)
          .cell(at(1, 5), 3, 4)
          .cell(at(1, 8), 1, 4),
        at(1, 9),
        1,
      ),
      removes(
        'NAKED_QUAD',
        new Setup()
          .cell(at(1, 1), 1, 2)
          .cell(at(1, 3), 2, 3)
          .cell(at(1, 5), 3, 4)
          .cell(at(1, 8), 1, 5),
        at(1, 9),
        1,
      ),
    ],
  ],
  X_WING: () => [
    [
      '두 행의 자리가 같은 두 열',
      removes(
        'X_WING',
        new Setup().only(row(1), 5, at(1, 2), at(1, 7)).only(row(6), 5, at(6, 2), at(6, 7)),
        at(9, 7),
        5,
      ),
      removes(
        'X_WING',
        new Setup().only(row(1), 5, at(1, 2), at(1, 7)).only(row(6), 5, at(6, 2), at(6, 8)),
        at(9, 7),
        5,
      ),
    ],
    [
      '두 열의 자리가 같은 두 행',
      removes(
        'X_WING',
        new Setup().only(col(1), 5, at(2, 1), at(7, 1)).only(col(6), 5, at(2, 6), at(7, 6)),
        at(7, 9),
        5,
      ),
      removes(
        'X_WING',
        new Setup().only(col(1), 5, at(2, 1), at(7, 1)).only(col(6), 5, at(2, 6), at(8, 6)),
        at(7, 9),
        5,
      ),
    ],
  ],
  XY_WING: () => {
    const wing = new Setup().cell(at(1, 1), 1, 2).cell(at(1, 5), 1, 3).cell(at(5, 1), 2, 3)
    const broken = new Setup().cell(at(1, 1), 1, 2).cell(at(1, 5), 1, 3).cell(at(5, 1), 2, 4)
    return [
      [
        '두 날개를 모두 보는 칸',
        removes('XY_WING', wing, at(5, 5), 3),
        removes('XY_WING', broken, at(5, 5), 3),
      ],
      [
        '한 날개만 보는 칸은 유지',
        removes('XY_WING', wing, at(5, 5), 3),
        removes('XY_WING', wing, at(5, 9), 3),
      ],
    ]
  },
  SWORDFISH: () => [
    [
      '세 행의 자리가 합쳐서 세 열',
      removes(
        'SWORDFISH',
        new Setup()
          .only(row(1), 5, at(1, 1), at(1, 4))
          .only(row(5), 5, at(5, 4), at(5, 7))
          .only(row(9), 5, at(9, 1), at(9, 7)),
        at(3, 1),
        5,
      ),
      removes(
        'SWORDFISH',
        new Setup()
          .only(row(1), 5, at(1, 1), at(1, 4))
          .only(row(5), 5, at(5, 4), at(5, 7))
          .only(row(9), 5, at(9, 1), at(9, 8)),
        at(3, 1),
        5,
      ),
    ],
  ],
  SIMPLE_COLORING: () => [
    [
      '두 색을 모두 보는 칸',
      removes(
        'SIMPLE_COLORING',
        new Setup()
          .only(row(1), 5, at(1, 1), at(1, 9))
          .only(col(9), 5, at(1, 9), at(9, 9))
          .only(row(9), 5, at(9, 9), at(9, 3)),
        at(2, 3),
        5,
      ),
      removes(
        'SIMPLE_COLORING',
        new Setup()
          .only(row(1), 5, at(1, 1), at(1, 9))
          .only(col(9), 5, at(1, 9), at(9, 9))
          .only(row(9), 5, at(9, 9), at(9, 3), at(9, 5)),
        at(2, 3),
        5,
      ),
    ],
    [
      '같은 색끼리 서로 보는 모순',
      removes(
        'SIMPLE_COLORING',
        new Setup()
          .only(row(1), 5, at(1, 1), at(1, 9))
          .only(col(9), 5, at(1, 9), at(8, 9))
          .only(box(9), 5, at(8, 9), at(9, 7))
          .only(row(9), 5, at(9, 7), at(9, 1)),
        at(1, 1),
        5,
      ),
      removes(
        'SIMPLE_COLORING',
        new Setup()
          .only(row(1), 5, at(1, 1), at(1, 9))
          .only(col(9), 5, at(1, 9), at(8, 9))
          .only(box(9), 5, at(8, 9), at(9, 7))
          .only(row(9), 5, at(9, 7), at(9, 1), at(9, 5)),
        at(1, 1),
        5,
      ),
    ],
  ],
}

describe('TC-UNIT-03 기법 15종', () => {
  it('등록된 기법과 예제가 하나씩 대응한다', () => {
    expect(TECHNIQUES.map(t => t.code).sort()).toEqual(Object.keys(CASES).sort())
    expect(TECHNIQUES.map(t => t.tier)).toEqual([...TECHNIQUES.map(t => t.tier)].sort())
  })

  for (const [code, build] of Object.entries(CASES)) {
    for (const [name, holds, broken] of build()) {
      it(`${code}: ${name}`, () => {
        expect(holds, '성립하는 예').toBe(true)
        expect(broken, '조건 하나를 깨뜨린 예').toBe(false)
      })
    }
  }
})
