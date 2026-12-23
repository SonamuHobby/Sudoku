import { describe, expect, it } from 'vitest'
import { VARIANT_PUZZLES } from '../../src/data/variants.ts'
import { digitsFromMask, digitToBit, popcount9 } from '../../src/engine/bitmask.ts'
import { conflictCells, isSolved, parseGrid } from '../../src/engine/board.ts'
import { solveExact } from '../../src/engine/exactSolver.ts'
import { generateFromSeed } from '../../src/engine/generateFromSeed.ts'
import { advancedSteps } from '../../src/engine/generator.ts'
import { cageCombos, KILLER_COMBINATIONS, reachableDigits } from '../../src/engine/killer.ts'
import {
  applyStep,
  createState,
  rate,
  replayPath,
  solveLogically,
} from '../../src/engine/logicalSolver.ts'
import { createRandom, shuffle } from '../../src/engine/prng.ts'
import { cage45, cageSum, cageSumStep } from '../../src/engine/techniques/cages.ts'
import {
  KILLER_TECHNIQUES,
  TECHNIQUES,
  techniqueOf,
  techniquesFor,
} from '../../src/engine/techniques/index.ts'
import { CLASSIC, DIAGONAL, type Rules, rulesFor, UNITS } from '../../src/engine/topology.ts'
import type { Cage, Puzzle, SolveStep, Tier, VariantPayload } from '../../src/engine/types.ts'
import {
  DIAGONAL_RULES,
  generateDiagonal,
  generateKiller,
  KILLER_RULES,
  quickGrade,
  VARIANT_LEVELS,
} from '../../src/engine/variantGenerator.ts'

const SOLVED = parseGrid(
  '671235498328497165459618372167942853832576914594183627913724586745869231286351749',
)!
const EMPTY = Array<number>(81).fill(0)
/** 1행 1열부터 세는 칸 번호 */
const at = (r: number, c: number): number => (r - 1) * 9 + c - 1
const change = (grid: readonly number[], edits: Record<number, number>): number[] =>
  grid.map((value, cell) => edits[cell] ?? value)

const cage = (cells: number[], sum: number): Cage => ({ id: 0, sum, cells })
const killer = (...cages: Cage[]): Rules =>
  rulesFor({ kind: 'killer', cages: cages.map((one, id) => ({ ...one, id })) })

/** 풀이를 확인한 내장 문제. 여러 검사가 함께 쓴다. */
const SOLUTIONS = VARIANT_PUZZLES.map(puzzle => {
  const givens = parseGrid(puzzle.givens)!
  const rules = rulesFor(puzzle.variant)
  const exact = solveExact(givens, undefined, rules)
  const logical = solveLogically(givens, undefined, rules)
  if (exact.status !== 'unique') throw new Error(`${puzzle.id}: ${exact.status}`)
  if (logical.status !== 'solved' || !logical.rating) throw new Error(`${puzzle.id}: 논리로 막힘`)
  return { puzzle, givens, rules, solution: exact.solution, logical, rating: logical.rating }
})

/**
 * 엔진과 코드를 나누지 않는 단순한 탐색. 앞 칸부터 1~9를 넣어 보며 해를 limit개까지 센다.
 * 유닛과 케이지의 중복, 다 채운 케이지의 합만 본다.
 */
function countSlowly(givens: readonly number[], variant: VariantPayload, limit: number): number {
  const grid = [...givens]
  const cages = variant.kind === 'killer' ? variant.cages : []
  const groups = Array.from({ length: 81 }, (_, cell) => {
    const [r, c] = [Math.floor(cell / 9), cell % 9]
    const own: number[][] = [[], [], []]
    for (let other = 0; other < 81; other++) {
      const [y, x] = [Math.floor(other / 9), other % 9]
      if (y === r) own[0]!.push(other)
      if (x === c) own[1]!.push(other)
      const sameBand = Math.floor(y / 3) === Math.floor(r / 3)
      if (sameBand && Math.floor(x / 3) === Math.floor(c / 3)) own[2]!.push(other)
    }
    if (variant.kind === 'diagonal' && r === c) own.push([0, 10, 20, 30, 40, 50, 60, 70, 80])
    if (variant.kind === 'diagonal' && r + c === 8) own.push([8, 16, 24, 32, 40, 48, 56, 64, 72])
    return [...own, ...cages.filter(({ cells }) => cells.includes(cell)).map(({ cells }) => cells)]
  })
  const fits = (cell: number): boolean => {
    for (const group of groups[cell]!) {
      for (const other of group) if (other !== cell && grid[other] === grid[cell]) return false
    }
    return cages.every(({ sum, cells }) => {
      if (!cells.includes(cell)) return true
      const total = cells.reduce((n, other) => n + grid[other]!, 0)
      return cells.some(other => !grid[other]) ? total < sum : total === sum
    })
  }
  for (let cell = 0; cell < 81; cell++) if (grid[cell] && !fits(cell)) return 0
  let count = 0
  const go = (from: number): void => {
    const cell = grid.indexOf(0, from)
    if (cell < 0) {
      count++
      return
    }
    for (let digit = 1; digit <= 9 && count < limit; digit++) {
      grid[cell] = digit
      if (fits(cell)) go(cell + 1)
    }
    grid[cell] = 0
  }
  go(0)
  return count
}

describe('TC-UNIT-12 변형 규칙의 위반을 거부한다', () => {
  it('대각선만 위반한 판', () => {
    // 행, 열, 박스는 모두 맞지만 대각선에는 같은 숫자가 있다.
    expect(isSolved(SOLVED, SOLVED, CLASSIC)).toBe(true)
    expect(solveExact(SOLVED).status).toBe('unique')
    expect(isSolved(SOLVED, SOLVED, DIAGONAL)).toBe(false)
    expect(solveExact(SOLVED, undefined, DIAGONAL)).toEqual({ status: 'invalid', nodes: 0 })

    const two = change(EMPTY, { [at(1, 1)]: 5, [at(9, 9)]: 5 })
    expect(conflictCells(two).size).toBe(0)
    expect([...conflictCells(two, DIAGONAL)].sort((a, b) => a - b)).toEqual([0, 80])
    expect(solveExact(two, undefined, DIAGONAL).status).toBe('invalid')
    // 대각선의 마지막 칸에 놓을 숫자가 없으면 위반은 없어도 해가 없다.
    const blocked = change(EMPTY, {
      ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8].map(d => [at(d, d), d])),
      [at(9, 1)]: 9,
    })
    expect(conflictCells(blocked, DIAGONAL).size).toBe(0)
    expect(solveExact(blocked, undefined, DIAGONAL).status).toBe('none')
  })

  it('합은 맞지만 숫자가 중복된 케이지', () => {
    // 1행 3열과 2행 4열은 행, 열, 박스가 모두 달라 클래식에서는 같은 숫자가 들어갈 수 있다.
    const grid = change(EMPTY, { [at(1, 3)]: 4, [at(1, 4)]: 1, [at(2, 4)]: 4 })
    const rules = killer(cage([at(1, 3), at(1, 4), at(2, 4)], 9))
    expect(conflictCells(grid).size).toBe(0)
    expect([...conflictCells(grid, rules)].sort((a, b) => a - b)).toEqual([at(1, 3), at(2, 4)])
    expect(solveExact(grid, undefined, rules).status).toBe('invalid')

    // 완성판에서 같은 상황인 케이지를 찾아 완주 판정도 확인한다.
    const cells = EMPTY.flatMap((_, cell) => {
      const below = cell + 10
      const fits = cell % 9 < 8 && cell < 72 && SOLVED[cell] === SOLVED[below]
      return fits ? [[cell, cell + 1, below]] : []
    })[0]!
    const sum = cells.reduce((n, cell) => n + SOLVED[cell]!, 0)
    expect(isSolved(SOLVED, SOLVED, killer(cage(cells, sum)))).toBe(false)
    expect(solveExact(SOLVED, undefined, killer(cage(cells, sum))).status).toBe('invalid')
  })

  it('합이 다른 케이지', () => {
    const cells = [at(1, 1), at(1, 2), at(2, 1)]
    const sum = cells.reduce((n, cell) => n + SOLVED[cell]!, 0)
    expect(isSolved(SOLVED, SOLVED, killer(cage(cells, sum)))).toBe(true)
    expect(solveExact(SOLVED, undefined, killer(cage(cells, sum))).status).toBe('unique')
    for (const wrong of [sum - 1, sum + 1]) {
      const rules = killer(cage(cells, wrong))
      expect(isSolved(SOLVED, SOLVED, rules)).toBe(false)
      expect(solveExact(SOLVED, undefined, rules).status).toBe('invalid')
      // 케이지에 빈칸이 남아 있으면 위반은 아니고 해가 없다.
      expect(solveExact(change(SOLVED, { [at(1, 1)]: 0 }), undefined, rules).status).toBe('none')
    }
  })

  it('칸마다 나눠 놓을 수 없는 합', () => {
    const cells = [at(1, 1), at(1, 2), at(1, 3)]
    const rules = killer(cage(cells, 6))
    const state = createState(EMPTY, rules)
    const set = (...lists: number[][]): void =>
      lists.forEach((digits, i) => {
        state.cands[cells[i]!] = digits.reduce((mask, d) => mask | digitToBit(d), 0)
      })
    // 후보를 모두 모으면 1, 2, 3이지만 앞의 두 칸이 모두 1이라 배치가 없다. 지울 근거로 쓰지 않는다.
    set([1], [1], [2, 3])
    expect(cageSumStep(state, rules.cages[0]!)).toBeNull()
    // 1과 2는 앞의 두 칸이 나눠 가지므로 세 번째 칸에는 3만 남는다.
    set([1, 2], [1, 2], [1, 2, 3])
    expect(cageSumStep(state, rules.cages[0]!)).toMatchObject({
      technique: 'CAGE_SUM',
      cells,
      eliminations: [{ cell: at(1, 3), mask: digitToBit(1) | digitToBit(2) }],
    })
    // 세 칸의 합 6은 1+2+3뿐인데 1행의 다른 칸에 3이 있다.
    expect(solveExact(change(EMPTY, { [at(1, 9)]: 3 }), undefined, rules).status).toBe('none')
    // 두 칸의 합 4는 1+3뿐인데 두 칸 모두 3을 놓을 수 없다.
    const pair = killer(cage([at(1, 1), at(2, 1)], 4))
    const noThree = change(EMPTY, { [at(3, 3)]: 3 })
    expect(conflictCells(noThree, pair).size).toBe(0)
    expect(solveExact(noThree, undefined, pair).status).toBe('none')
  })
})

describe('케이지 조합표', () => {
  it('칸 수와 합마다 빠짐없이 한 번씩 들어 있다', () => {
    let total = 0
    KILLER_COMBINATIONS.forEach((sums, size) =>
      sums.forEach((list, sum) => {
        expect(new Set(list).size).toBe(list.length)
        for (const combo of list) {
          expect(popcount9(combo)).toBe(size)
          expect(digitsFromMask(combo).reduce((a, b) => a + b, 0)).toBe(sum)
        }
        total += list.length
      }),
    )
    expect(total).toBe(512)
    expect(KILLER_COMBINATIONS[3]![8]!.map(digitsFromMask)).toEqual([
      [1, 2, 5],
      [1, 3, 4],
    ])
  })

  it('조합 도우미는 놓은 숫자를 포함하고 제외한 숫자가 없는 조합만 남긴다', () => {
    const combos = (used: number[], excluded: number[] = []): number[][] => {
      const mask = (digits: number[]): number => digits.reduce((m, d) => m | digitToBit(d), 0)
      return cageCombos(3, 10, mask(used), mask(excluded)).map(digitsFromMask)
    }
    expect(combos([])).toEqual([[1, 2, 7], [1, 3, 6], [1, 4, 5], [2, 3, 5]])
    expect(combos([3])).toEqual([[1, 3, 6], [2, 3, 5]])
    expect(combos([3], [2])).toEqual([[1, 3, 6]])
    expect(combos([8])).toEqual([])
    expect(cageCombos(2, 99)).toEqual([])
  })

  it('남은 합에 쓸 수 있는 숫자는 조합을 직접 센 결과와 같다', () => {
    for (let count = 0; count <= 9; count++) {
      for (const sum of [-1, 0, 3, 10, 17, 24, 30, 45, 46]) {
        for (let available = 0; available < 512; available += 7) {
          const slow = (KILLER_COMBINATIONS[count]![sum] ?? [])
            .filter(combo => (combo & available) === combo)
            .reduce((all, combo) => all | combo, 0)
          expect(reachableDigits(count, sum, available)).toBe(slow)
        }
      }
    }
  })
})

describe('킬러 기법', () => {
  it('기법 17개를 모두 찾고 규칙에 맞는 목록을 쉬운 순서로 준다', () => {
    expect(TECHNIQUES).toHaveLength(15)
    expect(techniquesFor(CLASSIC)).toBe(TECHNIQUES)
    expect(techniquesFor(DIAGONAL)).toBe(TECHNIQUES)
    const all = techniquesFor(killer())
    expect(all).toHaveLength(17)
    expect(new Set(all)).toEqual(new Set([...TECHNIQUES, ...KILLER_TECHNIQUES]))
    expect(all.map(t => t.tier)).toEqual([...all.map(t => t.tier)].sort())
    for (const technique of all) expect(techniqueOf(technique.code)).toBe(technique)
  })

  /** 완성판의 숫자로 케이지를 만든다. 적지 않은 칸은 한 칸짜리로 둔다. */
  const board = (...groups: number[][]): Rules => {
    const rest = EMPTY.flatMap((_, cell) => (groups.flat().includes(cell) ? [] : [[cell]]))
    return killer(
      ...[...groups, ...rest].map(cells =>
        cage(cells, cells.reduce((sum, cell) => sum + SOLVED[cell]!, 0)),
      ),
    )
  }
  const placed = (rules: Rules, values: readonly number[] = EMPTY): Set<string> =>
    new Set(
      [...cage45(createState(values, rules))].map(
        ({ place, units }) => `${units.join('+')}:${place!.cell}=${place!.digit}`,
      ),
    )

  it('CAGE_45: 구역 안에 남거나 밖으로 나온 한 칸을 정한다', () => {
    // 1행의 마지막 칸이 두 칸 아래로 이어진 케이지. 1행에서는 그 한 칸이 남는다.
    const inner = placed(board([at(1, 9), at(2, 9), at(3, 9)]))
    expect(inner).toContain(`0:${at(1, 9)}=${SOLVED[at(1, 9)]}`)
    // 1행의 세 칸과 2행의 한 칸. 1행에서 한 칸이 삐져나온다.
    const outer = placed(board([at(1, 4), at(1, 5), at(1, 6), at(2, 6)]))
    expect(outer).toContain(`0:${at(2, 6)}=${SOLVED[at(2, 6)]}`)
    // 이웃한 두 행에서만 셈이 끝나는 모양
    const wide = placed(
      board([at(1, 1), at(2, 1)], [at(1, 2), at(1, 3), at(2, 2)], [at(2, 5), at(3, 5), at(3, 4)]),
    )
    expect(wide).toContain(`0+1:${at(2, 5)}=${SOLVED[at(2, 5)]}`)
  })

  it('CAGE_45: 모르는 칸이 둘이면 정하지 않고, 하나를 놓으면 정한다', () => {
    const rules = board([at(1, 1), at(2, 1)], [at(1, 9), at(2, 9)])
    const inRow = (steps: Set<string>): string[] => [...steps].filter(step => step.startsWith('0:'))
    expect(inRow(placed(rules))).toEqual([])
    const values = change(EMPTY, { [at(1, 1)]: SOLVED[at(1, 1)]! })
    expect(inRow(placed(rules, values))).toEqual([
      `0:${at(1, 9)}=${SOLVED[at(1, 9)]}`,
      `0:${at(2, 9)}=${SOLVED[at(2, 9)]}`,
    ])
  })

  it('CAGE_45: 케이지에 들지 않은 칸이 있으면 쓰지 않는다', () => {
    expect([...cage45(createState(EMPTY, killer(cage([0, 9], 9))))]).toEqual([])
  })

  it('옹이는 케이지 합을 빼고 센다', () => {
    const step = (technique: SolveStep['technique'], place = false): SolveStep => ({
      technique,
      cells: [],
      digits: 0,
      units: [],
      eliminations: [],
      ...(place && { place: { cell: 0, digit: 1 } }),
    })
    const sum = step('CAGE_SUM')
    const pair = step('NAKED_PAIR')
    const put = step('NAKED_SINGLE', true)
    expect(rate([sum, put, sum, sum, put]).knots).toBe(0)
    expect(rate([sum, pair, sum, pair, put]).knots).toBe(1)
    expect(rate([pair, put, sum, pair, put]).knots).toBe(2)
  })
})

describe('단순한 탐색기와 해의 개수를 대조한다', () => {
  const expected = ['none', 'unique', 'multiple'] as const
  it.each(['diagonal', 'killer'] as const)('%s', kind => {
    const seen = { none: 0, unique: 0, multiple: 0 }
    const random = createRandom(`variants:${kind}`)
    for (const { puzzle, solution } of SOLUTIONS.filter(s => s.rules.kind === kind)) {
      const cells = shuffle(EMPTY.map((_, cell) => cell), random)
      for (const blanks of [36, 44, 54]) {
        const grid = [...solution]
        for (const cell of cells.slice(0, blanks)) grid[cell] = 0
        // 셋 중 하나는 남은 숫자 하나를 바꿔 해가 없는 판을 섞는다.
        const wrong = blanks === 44 ? cells[60]! : -1
        if (wrong >= 0) grid[wrong] = (grid[wrong]! % 9) + 1
        // 케이지가 모두 있으면 언제나 유일해라서, 가장 많이 비운 판에서는 케이지를 넷 중 하나만 남긴다.
        const variant: VariantPayload =
          puzzle.variant!.kind === 'killer' && blanks === 54
            ? { kind: 'killer', cages: puzzle.variant!.cages.filter(({ id }) => id % 4 === 0) }
            : puzzle.variant!
        const slow = countSlowly(grid, variant, 2)
        const { status } = solveExact(grid, undefined, rulesFor(variant))
        expect(status === 'invalid' ? 'none' : status, puzzle.id).toBe(expected[slow])
        seen[expected[slow]!]++
      }
    }
    // 세 결과가 모두 나와야 대조한 의미가 있다.
    for (const status of expected) expect(seen[status], status).toBeGreaterThan(5)
  })

  it('케이지 합 소거는 칸별 배치를 직접 센 결과와 같다', () => {
    let compared = 0
    for (const { givens, rules, rating } of SOLUTIONS.filter(s => s.rules.kind === 'killer')) {
      const state = createState(givens, rules)
      rating.path.forEach((step, n) => {
        if (n % 9 === 0) {
          for (const one of rules.cages) {
            const blanks = one.cells.filter(cell => !state.values[cell])
            const used = one.cells.map(cell => state.values[cell]!).filter(Boolean)
            const left = one.sum - used.reduce((a, b) => a + b, 0)
            const alive = blanks.map(() => 0)
            const go = (i: number, digits: number[]): void => {
              if (i === blanks.length) {
                if (digits.reduce((a, b) => a + b, 0) !== left) return
                digits.forEach((digit, k) => (alive[k]! |= digitToBit(digit)))
                return
              }
              for (const digit of digitsFromMask(state.cands[blanks[i]!]!)) {
                if (!digits.includes(digit) && !used.includes(digit)) go(i + 1, [...digits, digit])
              }
            }
            go(0, [])
            const want = blanks.flatMap((cell, i) => {
              const mask = state.cands[cell]! & ~alive[i]!
              return mask ? [{ cell, mask }] : []
            })
            expect(cageSumStep(state, one)?.eliminations ?? []).toEqual(want)
            compared++
          }
        }
        applyStep(state, step)
      })
    }
    expect(compared).toBeGreaterThan(1000)
  })
})

describe('내장 변형 문제 전수 검사', () => {
  it('제공하는 등급마다 4개 이상이고 서로 다르다', () => {
    for (const kind of ['diagonal', 'killer'] as const) {
      for (const difficulty of VARIANT_LEVELS[kind]) {
        const list = VARIANT_PUZZLES.filter(
          p => p.variant?.kind === kind && p.difficulty === difficulty,
        )
        expect(list.length).toBeGreaterThanOrEqual(4)
      }
    }
    expect(new Set(VARIANT_PUZZLES.map(p => p.id)).size).toBe(VARIANT_PUZZLES.length)
    expect(new Set(VARIANT_PUZZLES.map(p => p.givens + JSON.stringify(p.variant))).size).toBe(
      VARIANT_PUZZLES.length,
    )
  })

  const within = (x: number, [low, high]: readonly [number, number]): boolean =>
    x >= low && x <= high
  const clues = (values: readonly number[]): number => values.filter(Boolean).length

  it.each(SOLUTIONS.map(s => [s.puzzle.id, s] as const))(
    '%s 유일해, 논리 완주, 등급 조건, 옹이 수',
    (_, { puzzle, givens, rules, solution, logical, rating }) => {
      expect(logical.values).toEqual(solution)
      expect(isSolved(givens, solution, rules)).toBe(true)
      expect(rating.knots).toBe(puzzle.knots)

      const { difficulty, variant } = puzzle
      const rule = (variant!.kind === 'diagonal' ? DIAGONAL_RULES : KILLER_RULES)[difficulty]
      expect(rating.maxTier).toBe(rule.tier)
      expect(within(advancedSteps(rating), rule.advanced)).toBe(true)

      if (variant!.kind === 'diagonal') {
        expect(within(clues(givens), DIAGONAL_RULES[difficulty].clues)).toBe(true)
        givens.forEach((value, cell) => expect(!!value).toBe(!!givens[80 - cell]))
        // 대각선 규칙이 있어야만 해가 하나다.
        expect(solveExact(givens).status).toBe('multiple')
      } else {
        const { givens: count, maxCage, singles } = KILLER_RULES[difficulty]
        const { cages } = variant as { cages: Cage[] }
        expect(clues(givens)).toBe(count)
        expect(cages.flatMap(({ cells }) => cells).sort((a, b) => a - b)).toEqual(
          EMPTY.map((_, cell) => cell),
        )
        expect(cages.filter(({ cells }) => cells.length === 1).length).toBeLessThanOrEqual(singles)
        cages.forEach(({ id, sum, cells }, i) => {
          expect(id).toBe(i)
          expect(cells.length).toBeLessThanOrEqual(maxCage)
          expect(cells.reduce((n, cell) => n + solution[cell]!, 0)).toBe(sum)
          expect(new Set(cells.map(cell => solution[cell])).size).toBe(cells.length)
          // 첫 칸에서 위아래, 양옆으로만 옮겨 모든 칸에 닿는다.
          const reached = [cells[0]!]
          for (const cell of reached) {
            for (const other of cells) {
              const near =
                Math.abs(cell - other) === 9 ||
                (Math.abs(cell - other) === 1 &&
                  Math.floor(cell / 9) === Math.floor(other / 9))
              if (near && !reached.includes(other)) reached.push(other)
            }
          }
          expect(reached).toHaveLength(cells.length)
        })
      }

      // 저장한 형태의 풀이를 처음부터 재생해도 같은 해답에 닿는다.
      const stored = JSON.parse(JSON.stringify(rating.path)) as SolveStep[]
      expect(replayPath(givens, stored, rules)).toEqual(solution)
    },
  )

  it('풀이의 모든 단계와 그때 성립하는 케이지 단계가 해답을 지우지 않는다', () => {
    const counts: Record<string, number> = {}
    for (const { puzzle, givens, rules, solution, rating } of SOLUTIONS) {
      const state = createState(givens, rules)
      const check = (step: SolveStep): void => {
        counts[step.technique] = (counts[step.technique] ?? 0) + 1
        expect(!!step.place || step.eliminations.length > 0, puzzle.id).toBe(true)
        if (step.place) expect(step.place.digit, puzzle.id).toBe(solution[step.place.cell])
        for (const { cell, mask } of step.eliminations) {
          expect(state.cands[cell]! & mask).toBe(mask)
          expect(mask & digitToBit(solution[cell]!), puzzle.id).toBe(0)
        }
      }
      for (const step of rating.path) {
        for (const found of cageSum(state)) check(found)
        for (const found of cage45(state)) check(found)
        check(step)
        applyStep(state, step)
      }
    }
    expect(counts.CAGE_SUM).toBeGreaterThan(1000)
    expect(counts.CAGE_45).toBeGreaterThan(500)
  })
})

describe('변형 문제 생성', () => {
  const givensOf = ({ puzzle }: { puzzle: Puzzle | null }): unknown => [
    puzzle?.givens,
    puzzle?.variant,
    puzzle?.knots,
  ]

  it('내장 문제를 만든 시드는 지금도 같은 문제를 만든다', () => {
    for (const kind of ['diagonal', 'killer'] as const) {
      const make = kind === 'diagonal' ? generateDiagonal : generateKiller
      for (const difficulty of VARIANT_LEVELS[kind]) {
        const saved = VARIANT_PUZZLES.find(p => p.id === `b1:${kind}:${difficulty}:01`)!
        expect(givensOf(make(saved.id, difficulty)), saved.id).toEqual(givensOf({ puzzle: saved }))
      }
    }
  })

  it('시드에서 종류와 난이도를 읽어 같은 형태로 돌려준다', () => {
    for (const kind of ['diagonal', 'killer'] as const) {
      const seed = `v1:free:${kind}:medium:abc123`
      const { puzzle, boards } = generateFromSeed(seed)
      expect(puzzle).toMatchObject({ id: seed, seed, version: 'v1', difficulty: 'medium' })
      expect(puzzle!.variant!.kind).toBe(kind)
      expect(boards).toBeGreaterThan(0)
      expect(generateFromSeed(` ${seed} `).puzzle).toEqual(puzzle)
    }
    expect(generateFromSeed('v1:free:classic:easy:abc').puzzle!.variant).toBeUndefined()
    expect(() => generateFromSeed('v2:free:killer:easy:abc')).toThrow()
    expect(() => generateFromSeed('v1:daily:killer:2026-12-23:standard:hard')).toThrow()
  })

  it('한도 안에서 찾지 못하면 puzzle이 null이다', () => {
    expect(generateKiller('v1:free:killer:master:none', 'master', 0)).toEqual({
      puzzle: null,
      boards: 0,
    })
  })

  it('빠른 등급 확인은 표준 풀이의 결과와 같다', () => {
    const seen = { stuck: 0, easier: 0, exact: 0 }
    const compare = (givens: readonly number[], rules: Rules): void => {
      for (const tier of [1, 2, 3, 4, 5] as Tier[]) {
        const allowed = techniquesFor(rules).filter(t => t.tier <= tier)
        const result = solveLogically(givens, allowed, rules)
        const grade = quickGrade(givens, rules, tier)
        const want =
          result.status === 'stuck'
            ? 'stuck'
            : result.rating!.maxTier === tier
              ? 'exact'
              : 'easier'
        expect(grade).toBe(want)
        seen[grade]++
      }
    }
    for (const { givens, rules, solution } of SOLUTIONS) {
      compare(givens, rules)
      if (rules.kind === 'killer') {
        // 이웃한 케이지 둘을 합쳐 정보가 모자란 판. 숫자가 겹치면 합칠 수 없다.
        for (const from of [3, 11]) {
          const [a, b] = [rules.cages[from]!, rules.cages[from + 1]!]
          const cells = [...a.cells, ...b.cells]
          if (new Set(cells.map(cell => solution[cell])).size < cells.length) continue
          const cages = rules.cages.filter(one => one !== a && one !== b)
          compare(givens, killer(...cages, cage(cells, a.sum + b.sum)))
        }
      } else {
        const first = givens.findIndex(Boolean)
        compare(change(givens, { [first]: 0, [80 - first]: 0 }), rules)
      }
    }
    for (const count of Object.values(seen)) expect(count).toBeGreaterThan(20)
  })

  it('유닛 순서가 바뀌지 않았다', () => {
    // 저장된 풀이와 힌트가 유닛 번호를 쓰므로 변형의 앞 27개도 클래식과 같아야 한다.
    expect(DIAGONAL.units.slice(0, 27)).toEqual(UNITS)
    expect(killer().units).toEqual(UNITS)
  })
})
