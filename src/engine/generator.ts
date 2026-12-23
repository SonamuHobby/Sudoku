import { ALL_DIGITS, popcount9, singleBitToDigit } from './bitmask.ts'
import { formatGrid } from './board.ts'
import { NODE_LIMIT, solveExact } from './exactSolver.ts'
import { solveLogically } from './logicalSolver.ts'
import { createRandom, shuffle } from './prng.ts'
import { techniqueOf } from './techniques/index.ts'
import { boxOf, colOf, rowOf } from './topology.ts'
import type { Difficulty, Puzzle, Rating, Tier } from './types.ts'

export interface GradeRule {
  tier: Tier
  clues: readonly [min: number, max: number]
  /** 표준 경로에 나오는 Tier 3 이상 단계의 수 */
  advanced: readonly [min: number, max: number]
  /** 모을 완성판의 수. 여럿이면 마지막 옹이가 가장 늦게 오는 판을 고른다 */
  candidates: number
}

/** 등급 조건과 근거는 docs/03 3.2, docs/09 2장. 바꾸면 생성 버전을 올린다. */
export const GRADE_RULES: Record<Difficulty, GradeRule> = {
  easy: { tier: 1, clues: [36, 40], advanced: [0, 0], candidates: 1 },
  medium: { tier: 2, clues: [30, 36], advanced: [0, 0], candidates: 1 },
  hard: { tier: 3, clues: [26, 32], advanced: [2, 8], candidates: 4 },
  expert: { tier: 4, clues: [24, 30], advanced: [3, 14], candidates: 4 },
  master: { tier: 5, clues: [22, 30], advanced: [4, 30], candidates: 4 },
}

export const MAX_BOARDS = 1000

/** 규칙을 지키며 시드 순서로 채운 완성판. 탐색 한도를 넘기면 null. */
export function fillBoard(random: () => number, nodeLimit = NODE_LIMIT): number[] | null {
  const values = Array<number>(81).fill(0)
  const rows = new Uint16Array(9)
  const cols = new Uint16Array(9)
  const boxes = new Uint16Array(9)
  let nodes = 0
  const go = (): boolean => {
    if (++nodes > nodeLimit) return false
    let best = -1
    let bestMask = 0
    let bestCount = 10
    for (let cell = 0; cell < 81; cell++) {
      if (values[cell]) continue
      const mask = ALL_DIGITS & ~(rows[rowOf(cell)]! | cols[colOf(cell)]! | boxes[boxOf(cell)]!)
      const count = popcount9(mask)
      if (count < bestCount) {
        best = cell
        bestMask = mask
        bestCount = count
        if (count < 2) break
      }
    }
    if (best < 0) return true
    const bits: number[] = []
    for (let rest = bestMask; rest; rest &= rest - 1) bits.push(rest & -rest)
    for (const bit of shuffle(bits, random)) {
      values[best] = singleBitToDigit(bit)
      rows[rowOf(best)]! |= bit
      cols[colOf(best)]! |= bit
      boxes[boxOf(best)]! |= bit
      if (go()) return true
      values[best] = 0
      rows[rowOf(best)]! &= ~bit
      cols[colOf(best)]! &= ~bit
      boxes[boxOf(best)]! &= ~bit
      if (nodes > nodeLimit) return false
    }
    return false
  }
  return go() ? values : null
}

/** 180° 회전하면 서로 겹치는 칸끼리 묶은 41묶음 */
export const symmetricGroups = (): number[][] =>
  Array.from({ length: 41 }, (_, cell) => (cell === 40 ? [40] : [cell, 80 - cell]))

export const advancedSteps = ({ path }: Rating): number =>
  path.filter(step => techniqueOf(step.technique).tier >= 3).length

/** 마지막 옹이 전에 놓은 칸의 비율. 클수록 끝까지 생각할 거리가 남는다. 옹이가 없으면 0. */
export function lastKnotAt({ path }: Rating): number {
  let placed = 0
  let last = 0
  path.forEach((step, i) => {
    if (step.place) placed++
    else if (i === 0 || path[i - 1]!.place) last = placed
  })
  return placed ? last / placed : 0
}

const within = (x: number, [min, max]: readonly [number, number]): boolean => x >= min && x <= max

/** 칸을 대칭으로 비우며 등급 조건을 만족하는 보드를 찾는다. */
function carve(solution: number[], rule: GradeRule, random: () => number) {
  const values = [...solution]
  let clues = 81
  let best: { givens: string; knots: number; last: number } | null = null
  for (const group of shuffle(symmetricGroups(), random)) {
    if (clues - group.length < rule.clues[0]) break
    for (const cell of group) values[cell] = 0
    if (solveExact(values).status !== 'unique') {
      for (const cell of group) values[cell] = solution[cell]!
      continue
    }
    clues -= group.length
    if (clues > rule.clues[1]) continue
    const result = solveLogically(values)
    if (result.status !== 'solved' || !result.rating) continue
    const { rating } = result
    if (rating.maxTier !== rule.tier || !within(advancedSteps(rating), rule.advanced)) continue
    const last = lastKnotAt(rating)
    // 초급과 중급은 단서가 가장 적은 보드, 상급 이상은 마지막 옹이가 가장 늦은 보드
    if (!best || rule.tier <= 2 || last > best.last) {
      best = { givens: formatGrid(values), knots: rating.knots, last }
    }
  }
  return best
}

export interface Generated {
  puzzle: Puzzle | null
  /** 시도한 완성판의 수 */
  boards: number
}

/** 같은 시드는 언제나 같은 문제를 만든다. 한도 안에서 찾지 못하면 puzzle이 null이다. */
export function generateClassic(
  seed: string,
  difficulty: Difficulty,
  maxBoards = MAX_BOARDS,
): Generated {
  const rule = GRADE_RULES[difficulty]
  const found: { givens: string; knots: number; last: number }[] = []
  let boards = 0
  while (boards < maxBoards && found.length < rule.candidates) {
    const random = createRandom(`${seed}:try:${boards++}`)
    const solution = fillBoard(random)
    const best = solution && carve(solution, rule, random)
    if (best) found.push(best)
  }
  const pick = found.reduce<(typeof found)[number] | null>(
    (best, one) => (!best || one.last > best.last ? one : best),
    null,
  )
  return {
    boards,
    puzzle: pick && {
      id: seed,
      version: 'v1',
      seed,
      difficulty,
      givens: pick.givens,
      knots: pick.knots,
    },
  }
}
