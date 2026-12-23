import { describe, expect, it } from 'vitest'
import {
  ALL_DIGITS,
  digitsFromMask,
  digitToBit,
  popcount9,
  singleBitToDigit,
} from '../../src/engine/bitmask.ts'
import { conflictCells, isSolved, legalCandidates, parseGrid } from '../../src/engine/board.ts'
import { solveExact } from '../../src/engine/exactSolver.ts'
import { boxOf, colOf, PEERS, rowOf, sees, UNITS, unitsOf } from '../../src/engine/topology.ts'

const SOLVED = parseGrid(
  '671235498328497165459618372167942853832576914594183627913724586745869231286351749',
)!
const UNIQUE = parseGrid(
  '001200000020407160000000000060040850002506900094080020000000000045809030000001700',
)!

describe('TC-UNIT-01 후보 비트와 토폴로지', () => {
  it('0~511의 개수와 왕복 변환이 맞다', () => {
    for (let mask = 0; mask <= ALL_DIGITS; mask++) {
      const digits = digitsFromMask(mask)
      expect(popcount9(mask)).toBe(digits.length)
      expect(digits.reduce((m, d) => m | digitToBit(d), 0)).toBe(mask)
      expect(singleBitToDigit(mask)).toBe(digits.length === 1 ? digits[0] : 0)
    }
  })

  it('유닛 27개는 9칸씩이고 81칸을 행·열·박스마다 한 번씩 덮는다', () => {
    expect(UNITS).toHaveLength(27)
    for (const start of [0, 9, 18]) {
      const cells = UNITS.slice(start, start + 9).flat()
      expect(new Set(cells).size).toBe(81)
    }
    for (let cell = 0; cell < 81; cell++) {
      expect(unitsOf(cell).every(unit => UNITS[unit]!.includes(cell))).toBe(true)
    }
    expect([rowOf(40), colOf(40), boxOf(40)]).toEqual([4, 4, 4])
    expect([rowOf(8), colOf(8), boxOf(8)]).toEqual([0, 8, 2])
  })

  it('피어는 칸마다 20개이고 서로를 본다', () => {
    PEERS.forEach((peers, cell) => {
      expect(new Set(peers).size).toBe(20)
      expect(peers).not.toContain(cell)
      for (const peer of peers) expect(sees(peer, cell)).toBe(true)
    })
  })
})

describe('TC-UNIT-02 유일해', () => {
  const change = (grid: number[], edits: Record<number, number>): number[] =>
    grid.map((value, cell) => edits[cell] ?? value)

  it('유일해와 해답을 찾는다', () => {
    const result = solveExact(UNIQUE)
    expect(result).toMatchObject({ status: 'unique', solution: SOLVED })
    expect(solveExact(SOLVED).status).toBe('unique')
  })

  it('형식 오류와 중복 입력을 구분한다', () => {
    expect(solveExact([1, 2, 3]).status).toBe('invalid')
    expect(solveExact(change(UNIQUE, { 0: 10 })).status).toBe('invalid')
    expect(solveExact(change(UNIQUE, { 0: 1 })).status).toBe('invalid')
    expect(parseGrid('1'.repeat(80))).toBeNull()
    expect(parseGrid('x'.repeat(81))).toBeNull()
  })

  it('중복은 없지만 해가 없는 보드는 none이다', () => {
    // 1행에 1~8을 놓고 마지막 칸의 열에 9를 두면 그 칸에 놓을 숫자가 없다.
    const grid = Array<number>(81).fill(0)
    for (let i = 0; i < 8; i++) grid[i] = i + 1
    grid[8 + 9 * 5] = 9
    expect(conflictCells(grid).size).toBe(0)
    expect(solveExact(grid).status).toBe('none')
  })

  it('다중해는 두 번째 해에서 멈춘다', () => {
    const empty = solveExact(Array<number>(81).fill(0))
    expect(empty.status).toBe('multiple')
    expect(empty.nodes).toBeLessThan(200)
    expect(solveExact(change(UNIQUE, { 2: 0, 3: 0, 10: 0 })).status).toBe('multiple')
  })

  it('탐색 한도를 넘기면 무해가 아니라 보류다', () => {
    expect(solveExact(UNIQUE, 5).status).toBe('aborted')
  })
})

describe('보드 판정', () => {
  it('초기 숫자가 바뀐 완성판은 완주가 아니다', () => {
    expect(isSolved(UNIQUE, SOLVED)).toBe(true)
    // 숫자 1과 2를 전부 맞바꾸면 규칙은 지키지만 초기 숫자가 다르다.
    const swapped = SOLVED.map(v => (v === 1 ? 2 : v === 2 ? 1 : v))
    expect(conflictCells(swapped).size).toBe(0)
    expect(isSolved(UNIQUE, swapped)).toBe(false)
    expect(isSolved(UNIQUE, UNIQUE)).toBe(false)
  })

  it('같은 유닛의 중복만 충돌로 본다', () => {
    const grid = Array<number>(81).fill(0)
    grid[0] = 5
    grid[8] = 5
    grid[40] = 5
    expect([...conflictCells(grid)].sort((a, b) => a - b)).toEqual([0, 8])
    expect(legalCandidates(grid)[1]! & digitToBit(5)).toBe(0)
    expect(legalCandidates(grid)[0]).toBe(0)
  })
})
