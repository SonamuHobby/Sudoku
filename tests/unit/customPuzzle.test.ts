import { describe, expect, test } from 'vitest'
import { PUZZLES } from '../../src/data/puzzles.ts'
import { checkCustom, readGrid } from '../../src/engine/customPuzzle.ts'
import { solveExact } from '../../src/engine/exactSolver.ts'

const known = PUZZLES.find(({ difficulty }) => difficulty === 'expert')!
const digits = Array.from(known.givens, Number)
const rows = (text: string): string[] => text.match(/.{9}/g)!

describe('TC-E2E-13 81자 읽기', () => {
  test('0, 점, 줄바꿈과 칸 사이 공백을 모두 같은 문제로 읽는다', () => {
    const { givens } = known
    const dotted = givens.replaceAll('0', '.')
    const forms = [
      givens,
      dotted,
      rows(dotted).join('\n'),
      `\n${rows(givens).join('\r\n')}\r\n\r\n`,
      Array.from(givens).join(' '),
    ]
    for (const form of forms) expect(readGrid(form)).toEqual({ status: 'ok', givens })
  })

  test('빈칸을 공백으로 적은 문제는 줄 끝의 공백이 잘려도 읽는다', () => {
    const spaced = rows(known.givens.replaceAll('0', ' '))
    const givens = { status: 'ok', givens: known.givens }
    expect(readGrid(spaced.join('\n'))).toEqual(givens)
    expect(readGrid(spaced.map(row => row.trimEnd()).join('\n'))).toEqual(givens)
    expect(readGrid(spaced.join(''))).toEqual(givens)
  })

  test('읽을 수 없는 글자는 몇 번째 줄의 몇 번째 글자인지 알려 준다', () => {
    const lines = rows(known.givens)
    lines[2] = `${lines[2]!.slice(0, 4)}x${lines[2]!.slice(5)}`
    expect(readGrid(lines.join('\n'))).toEqual({
      status: 'character',
      character: 'x',
      line: 3,
      column: 5,
    })
    expect(readGrid('12가')).toEqual({
      status: 'character',
      character: '가',
      line: null,
      column: 3,
    })
  })

  test('칸이 모자라거나 남으면 읽은 칸 수를 알려 준다', () => {
    expect(readGrid('')).toEqual({ status: 'length', count: 0 })
    expect(readGrid(known.givens.slice(1))).toEqual({ status: 'length', count: 80 })
    expect(readGrid(`${known.givens}0`)).toEqual({ status: 'length', count: 82 })
    // 점으로 빈칸을 적은 문제에서 한 글자가 빠졌으면 공백으로 채우지 않는다.
    const short = rows(known.givens.replaceAll('0', '.'))
    short[4] = short[4]!.slice(1)
    expect(readGrid(short.join('\n'))).toEqual({ status: 'length', count: 80 })
  })
})

describe('TC-E2E-13 외부 문제 판정', () => {
  test('풀 수 있는 문제는 표준 풀이의 등급과 옹이 수를 붙인다', () => {
    const { difficulty, givens, knots } = known
    const found = checkCustom(givens)
    expect(found).toMatchObject({
      status: 'playable',
      puzzle: { version: 'custom', difficulty, givens, knots },
    })
    const id = found.status === 'playable' ? found.puzzle.id : ''
    expect(id).toMatch(/^custom:[0-9a-z]+$/)
    expect(checkCustom(givens)).toEqual(found)
  })

  test('문제마다 ID가 다르다', () => {
    const ids = PUZZLES.map(({ givens }) => {
      const found = checkCustom(givens)
      return found.status === 'playable' ? found.puzzle.id : null
    })
    expect(ids).not.toContain(null)
    expect(new Set(ids).size).toBe(PUZZLES.length)
  })

  test('같은 줄에 같은 숫자가 있으면 겹친 칸을 알려 준다', () => {
    const twice = [...digits]
    const given = digits.findIndex(Boolean)
    const blank = digits.findIndex(
      (value, cell) => !value && Math.floor(cell / 9) === Math.floor(given / 9),
    )
    twice[blank] = digits[given]!
    const found = checkCustom(twice.join(''))
    expect(found.status).toBe('conflict')
    expect(found.status === 'conflict' && found.cells).toEqual(
      expect.arrayContaining([given, blank]),
    )
  })

  test('겹치지는 않지만 답이 없는 문제', () => {
    const exact = solveExact(digits)
    const solution = exact.status === 'unique' ? exact.solution : []
    const cell = digits.findIndex((value, i) => {
      if (value) return false
      const wrong = [...digits]
      wrong[i] = (solution[i]! % 9) + 1
      return checkCustom(wrong.join('')).status === 'none'
    })
    expect(cell).toBeGreaterThanOrEqual(0)
  })

  test('답이 여러 개인 문제', () => {
    expect(checkCustom('0'.repeat(81))).toEqual({ status: 'multiple' })
    const exact = solveExact(digits)
    const solution = exact.status === 'unique' ? exact.solution.join('') : ''
    expect(checkCustom(`${'0'.repeat(27)}${solution.slice(27)}`)).toEqual({ status: 'multiple' })
  })

  test('답은 하나지만 지원 기법으로 끝까지 풀리지 않는 문제에는 등급을 매기지 않는다', () => {
    const inkala = '800000000003600000070090200050007000000045700000100030001000068008500010090000400'
    expect(solveExact(Array.from(inkala, Number)).status).toBe('unique')
    expect(checkCustom(inkala)).toEqual({ status: 'ungraded' })
  })

  test('빈칸이 없으면 풀 것이 없다고 알린다', () => {
    const exact = solveExact(digits)
    const solution = exact.status === 'unique' ? exact.solution.join('') : ''
    expect(checkCustom(solution)).toEqual({ status: 'complete' })
  })
})
