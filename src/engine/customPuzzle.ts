import { conflictCells, parseGrid } from './board.ts'
import { solveExact } from './exactSolver.ts'
import { solveLogically } from './logicalSolver.ts'
import type { Difficulty, Puzzle } from './types.ts'

export type GridText =
  | { status: 'ok'; givens: string }
  /** 숫자, 점, 공백이 아닌 글자. 줄과 글자는 1부터 센다. 한 줄뿐이면 line은 null */
  | { status: 'character'; character: string; line: number | null; column: number }
  /** 칸으로 읽은 글자가 81개가 아니다 */
  | { status: 'length'; count: number }

/** 붙여넣은 문제를 81자로 읽는다. 빈칸은 0, 점, 공백으로 적을 수 있다. */
export function readGrid(text: string): GridText {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const single = lines.filter(line => line.trim()).length < 2
  for (const [i, line] of lines.entries()) {
    const characters = Array.from(line)
    const column = characters.findIndex(character => !/[0-9.\s]/.test(character))
    if (column < 0) continue
    const character = characters[column]!
    return { status: 'character', character, line: single ? null : i + 1, column: column + 1 }
  }

  const ok = (cells: string): GridText => ({ status: 'ok', givens: cells.replace(/\D/g, '0') })
  const packed = lines.join('').replace(/\s/g, '')
  if (packed.length === 81) return ok(packed)
  // 0이나 점이 없으면 빈칸을 공백으로 적은 문제다. 줄 끝의 공백은 복사하면서 잘렸을 수 있다.
  if (packed && !/[0.]/.test(packed)) {
    while (lines.length > 9 && !lines.at(-1)!.trim()) lines.pop()
    while (lines.length > 9 && !lines[0]!.trim()) lines.shift()
    const rows = lines.map(line => line.trimEnd())
    const square = rows.length === 9 && rows.every(row => row.length <= 9)
    const spaced = square ? rows.map(row => row.padEnd(9)).join('') : lines.join('')
    if (spaced.length === 81) return ok(spaced)
  }
  return { status: 'length', count: packed.length }
}

export type CustomCheck =
  | { status: 'playable'; puzzle: Puzzle }
  /** 같은 줄이나 박스에 같은 숫자가 있다 */
  | { status: 'conflict'; cells: number[] }
  | { status: 'none' }
  | { status: 'multiple' }
  /** 해는 하나지만 지원하는 기법만으로는 끝까지 풀리지 않는다. 등급을 매기지 않는다 */
  | { status: 'ungraded' }
  /** 빈칸이 없다 */
  | { status: 'complete' }
  /** 탐색 한도 안에서 판정하지 못했다. 해가 없다고 단정하지 않는다 */
  | { status: 'undecided' }

const LEVELS: readonly Difficulty[] = ['easy', 'medium', 'hard', 'expert', 'master']

/** 64비트 FNV-1a. 같은 문제는 언제나 같은 ID가 된다. */
function customId(givens: string): string {
  let hash = 0xcbf29ce484222325n
  for (const digit of givens) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(digit.charCodeAt(0))) * 0x100000001b3n)
  }
  return `custom:${hash.toString(36)}`
}

/** 밖에서 가져온 81자가 이 앱에서 풀 수 있는 문제인지 가린다. */
export function checkCustom(givens: string): CustomCheck {
  const values = parseGrid(givens)
  if (!values) throw new Error('81자 숫자가 아닙니다')
  const conflicts = conflictCells(values)
  if (conflicts.size) return { status: 'conflict', cells: [...conflicts] }
  if (!values.includes(0)) return { status: 'complete' }

  const exact = solveExact(values)
  if (exact.status === 'aborted') return { status: 'undecided' }
  if (exact.status === 'multiple') return { status: 'multiple' }
  if (exact.status !== 'unique') return { status: 'none' }
  const logical = solveLogically(values)
  if (logical.status !== 'solved' || !logical.rating) return { status: 'ungraded' }
  const { maxTier, knots } = logical.rating
  const difficulty = LEVELS[maxTier - 1]!
  return {
    status: 'playable',
    puzzle: { id: customId(givens), version: 'custom', difficulty, givens, knots },
  }
}
