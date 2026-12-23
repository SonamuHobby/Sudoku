import { ALL_DIGITS, digitToBit, popcount9, singleBitToDigit } from './bitmask.ts'
import { formatGrid } from './board.ts'
import { solveExact } from './exactSolver.ts'
import { advancedSteps, fillBoard, type Generated, symmetricGroups } from './generator.ts'
import { applyStep, createState, isKnotStep, nextStep, solveLogically } from './logicalSolver.ts'
import { createRandom, shuffle } from './prng.ts'
import { cage45, cageSumStep } from './techniques/cages.ts'
import { type LogicState, techniquesFor } from './techniques/index.ts'
import { boxOf, CLASSIC, DIAGONAL, PEERS, type Rules, rulesFor, sees, UNITS } from './topology.ts'
import type { Cage, Difficulty, Rating, Tier, Values, VariantPayload } from './types.ts'

type Range = readonly [min: number, max: number]

interface VariantRule {
  tier: Tier
  /** 표준 경로에 나오는 Tier 3 이상 단계의 수 */
  advanced: Range
  /** 모을 후보의 수. 여럿이면 마지막 옹이가 가장 늦게 오는 판을 고른다 */
  candidates: number
}

export interface DiagonalRule extends VariantRule {
  clues: Range
}

export interface KillerRule extends VariantRule {
  /** 초기 숫자의 수. 박스마다 고르게 나눈다 */
  givens: number
  maxCage: number
  /** 한 칸짜리 케이지의 최대 개수. 숫자를 그대로 알려 주는 것과 같다 */
  singles: number
}

/** 등급 조건과 측정값은 docs/03 6장. 바꾸면 생성 버전을 올린다. */
export const DIAGONAL_RULES: Record<Difficulty, DiagonalRule> = {
  easy: { tier: 1, clues: [30, 36], advanced: [0, 0], candidates: 1 },
  medium: { tier: 2, clues: [24, 30], advanced: [0, 0], candidates: 1 },
  hard: { tier: 3, clues: [18, 28], advanced: [2, 8], candidates: 4 },
  expert: { tier: 4, clues: [16, 26], advanced: [3, 14], candidates: 4 },
  master: { tier: 5, clues: [16, 26], advanced: [4, 30], candidates: 4 },
}

export const KILLER_RULES: Record<Difficulty, KillerRule> = {
  easy: { tier: 1, givens: 9, maxCage: 3, singles: 3, advanced: [0, 0], candidates: 1 },
  medium: { tier: 2, givens: 0, maxCage: 4, singles: 4, advanced: [0, 0], candidates: 1 },
  hard: { tier: 3, givens: 0, maxCage: 4, singles: 4, advanced: [2, 12], candidates: 4 },
  expert: { tier: 4, givens: 0, maxCage: 5, singles: 4, advanced: [3, 20], candidates: 4 },
  master: { tier: 5, givens: 0, maxCage: 5, singles: 4, advanced: [4, 30], candidates: 4 },
}

/** 화면에서 고를 수 있는 난이도. 측정 결과 두 변형 모두 다섯 등급을 만들 수 있다. */
export const VARIANT_LEVELS: Record<'diagonal' | 'killer', readonly Difficulty[]> = {
  diagonal: ['easy', 'medium', 'hard', 'expert', 'master'],
  killer: ['easy', 'medium', 'hard', 'expert', 'master'],
}

export const VARIANT_MAX_BOARDS = 100
/** 완성판을 이만큼 썼으면 후보가 모자라도 있는 것 중에서 고른다. 오래 걸리는 시드의 시간을 줄인다. */
const ENOUGH_BOARDS = 12

/** 대각선까지 지키며 시드 순서로 채운 완성판. 탐색 한도를 넘기면 null. */
function fillDiagonal(random: () => number, nodeLimit = 2000): number[] | null {
  const { units, unitsOf } = DIAGONAL
  const values = Array<number>(81).fill(0)
  const used = new Uint16Array(units.length)
  let nodes = 0
  const go = (): boolean => {
    if (++nodes > nodeLimit) return false
    let best = -1
    let bestMask = 0
    let bestCount = 10
    for (let cell = 0; cell < 81; cell++) {
      if (values[cell]) continue
      let mask = ALL_DIGITS
      for (const unit of unitsOf[cell]!) mask &= ~used[unit]!
      const count = popcount9(mask)
      if (count >= bestCount) continue
      best = cell
      bestMask = mask
      bestCount = count
      if (count < 2) break
    }
    if (best < 0) return true
    const bits: number[] = []
    for (let rest = bestMask; rest; rest &= rest - 1) bits.push(rest & -rest)
    for (const bit of shuffle(bits, random)) {
      values[best] = singleBitToDigit(bit)
      for (const unit of unitsOf[best]!) used[unit]! |= bit
      if (go()) return true
      values[best] = 0
      for (const unit of unitsOf[best]!) used[unit]! &= ~bit
    }
    return false
  }
  return go() ? values : null
}

/** 행마다, 이어서 열마다 박스 셋으로 나눈 세 칸 묶음. 54개 */
const SEGMENTS = Array.from({ length: 54 }, (_, i) =>
  UNITS[Math.floor(i / 3)]!.slice((i % 3) * 3, (i % 3) * 3 + 3),
)
/** 묶음마다 같은 박스의 나머지 두 묶음과 같은 줄의 나머지 두 묶음 */
const BESIDE = SEGMENTS.map((_, i) => {
  const line = Math.floor(i / 3)
  const band = line - (line % 3)
  return {
    box: [band, band + 1, band + 2].filter(l => l !== line).map(l => l * 3 + (i % 3)),
    line: [0, 1, 2].filter(x => x !== i % 3).map(x => line * 3 + x),
  }
})

/** 박스나 줄에서 한 묶음에만 있는 숫자를 겹치는 쪽에서 지운다. 포인팅과, both면 박스/라인 축소까지. */
function lockCandidates(cands: number[], both: boolean): boolean {
  const masks = SEGMENTS.map(cells => cands[cells[0]!]! | cands[cells[1]!]! | cands[cells[2]!]!)
  let changed = false
  const clear = (segments: readonly number[], digits: number): void => {
    for (const segment of segments) {
      if (!(masks[segment]! & digits)) continue
      for (const cell of SEGMENTS[segment]!) cands[cell]! &= ~digits
      masks[segment]! &= ~digits
      changed = true
    }
  }
  BESIDE.forEach(({ box, line }, i) => {
    const mask = masks[i]!
    clear(line, mask & ~(masks[box[0]!]! | masks[box[1]!]!))
    if (both) clear(box, mask & ~(masks[line[0]!]! | masks[line[1]!]!))
  })
  return changed
}

/**
 * 쉬운 단계를 더 없을 때까지 한꺼번에 적용한다. 표준 풀이처럼 한 단계마다 처음부터 다시 찾지 않아 빠르다.
 * 목표보다 쉬운 Tier의 기법만 쓴다. Tier 2는 줄의 유일 후보, 45 규칙, 포인팅이고 Tier 3은 박스/라인 축소다.
 */
function settle(state: LogicState, tier: Tier, checked: number[]): void {
  const wide = tier > 2
  const { values, cands, rules } = state
  const { units, peers, cages } = rules
  const put = (cell: number, bit: number): void => {
    values[cell] = singleBitToDigit(bit)
    cands[cell] = 0
    for (const peer of peers[cell]!) cands[peer]! &= ~bit
  }
  const cageKey = ({ cells }: Cage): number =>
    cells.reduce((key, cell) => key * 512 + cands[cell]!, 1)
  let changed = true
  while (changed) {
    changed = false
    for (let cell = 0; cell < 81; cell++) {
      if (popcount9(cands[cell]!) !== 1) continue
      put(cell, cands[cell]!)
      changed = true
    }
    for (let unit = wide ? 0 : 18; unit < (wide ? units.length : 27); unit++) {
      let once = 0
      let twice = 0
      for (const cell of units[unit]!) {
        twice |= once & cands[cell]!
        once |= cands[cell]!
      }
      for (let rest = once & ~twice; rest; rest &= rest - 1) {
        const bit = rest & -rest
        put(units[unit]!.find(cell => cands[cell]! & bit)!, bit)
        changed = true
      }
    }
    if (changed) continue
    for (let i = 0; i < cages.length; i++) {
      // 후보가 그대로인 케이지는 다시 보지 않는다.
      if (checked[i] === cageKey(cages[i]!)) continue
      const step = cageSumStep(state, cages[i]!)
      if (step) {
        applyStep(state, step)
        changed = true
      }
      checked[i] = cageKey(cages[i]!)
    }
    if (changed || !wide) continue
    if (cages.length) {
      for (const step of cage45(state)) {
        applyStep(state, step)
        changed = true
      }
    }
    changed ||= lockCandidates(cands, tier > 3)
  }
}

/** stuck: tier까지의 기법으로 풀리지 않음, easier: tier 기법 없이 풀림, exact: tier 기법이 꼭 필요함 */
export type Grade = 'stuck' | 'easier' | 'exact'

/** 표준 경로를 만들지 않고 최고 기법이 tier인지만 빠르게 확인한다. 풀리면 해는 하나뿐이다. */
export function quickGrade(givens: Values, rules: Rules, tier: Tier): Grade {
  const all = techniquesFor(rules)
  // settle이 대신하는 기법은 뺀다.
  const lower = all.filter(
    ({ tier: own, code }) => own > 2 && own < tier && code !== 'BOX_LINE_REDUCTION',
  )
  const same = tier === 1 ? [] : all.filter(technique => technique.tier === tier)
  const state = createState(givens, rules)
  const checked: number[] = []
  let used = tier === 1
  settle(state, tier, checked)
  while (state.values.includes(0)) {
    // 한 기법이 찾는 소거를 모두 적용한 뒤 쉬운 단계로 돌아간다. 순서가 달라도 풀리는지는 같다.
    const moved = lower.some(technique => {
      let any = false
      for (const step of technique.find(state)) {
        applyStep(state, step)
        any = true
      }
      return any
    })
    if (!moved) {
      const step = nextStep(state, same)
      if (!step) return 'stuck'
      applyStep(state, step)
      used = true
    }
    settle(state, tier, checked)
  }
  return used ? 'exact' : 'easier'
}

/** 마지막 옹이 전에 놓은 칸의 비율. 케이지 합은 옹이로 세지 않는다. */
export function lastVariantKnotAt({ path }: Rating): number {
  let placed = 0
  let last = 0
  let inKnot = false
  for (const step of path) {
    if (step.place) {
      placed++
      inKnot = false
    } else if (isKnotStep(step) && !inKnot) {
      last = placed
      inKnot = true
    }
  }
  return placed ? last / placed : 0
}

/**
 * 문제를 조금씩 어렵게 하는 작업(칸 비우기, 케이지 합치기)을 순서대로 적용한다.
 * 여러 개를 한꺼번에 해 보고, 풀리지 않으면 절반씩 줄여 막는 작업 하나만 건너뛴다.
 * 등급에 맞는 판이 될 때마다 내놓는다.
 */
function* harden<Board, Op>(
  start: Board,
  ops: readonly Op[],
  apply: (board: Board, ops: readonly Op[]) => Board | null,
  grade: (board: Board) => Grade,
): Generator<Board, void> {
  let board = start
  let at = 0
  let size = 32
  for (let tries = 0; at < ops.length && tries < 80; tries++) {
    const next = apply(board, ops.slice(at, at + size))
    const result = next ? grade(next) : 'easier'
    if (result === 'stuck') {
      if (size === 1) at++
      else size >>= 1
      continue
    }
    if (next) board = next
    at += size
    size *= 2
    if (next && result === 'exact') yield board
  }
}

interface Found {
  givens: string
  knots: number
  last: number
  variant: VariantPayload
}

const within = (x: number, [min, max]: Range): boolean => x >= min && x <= max

/** 표준 풀이로 등급 조건을 확인한다. 유일해는 탐색으로 한 번 더 확인한다. */
function judge(givens: Values, variant: VariantPayload, rule: VariantRule): Found | null {
  const rules = rulesFor(variant)
  const result = solveLogically(givens, undefined, rules)
  if (result.status !== 'solved' || !result.rating) return null
  const { rating } = result
  if (rating.maxTier !== rule.tier || !within(advancedSteps(rating), rule.advanced)) return null
  if (solveExact(givens, undefined, rules).status !== 'unique') return null
  return {
    givens: formatGrid(givens),
    knots: rating.knots,
    last: lastVariantKnotAt(rating),
    variant,
  }
}

/** 초급과 중급은 가장 많이 덜어 낸 판, 상급 이상은 마지막 옹이가 가장 늦은 판 */
const better = (rule: VariantRule, best: Found | null, one: Found): Found =>
  !best || rule.tier <= 2 || one.last > best.last ? one : best

/** 대칭인 칸을 함께 비운다. */
function carveDiagonal(rule: DiagonalRule, random: () => number): Found | null {
  const solution = fillDiagonal(random)
  if (!solution) return null
  const count = (values: Values): number => values.filter(Boolean).length
  const boards = harden(
    solution as Values,
    shuffle(symmetricGroups(), random),
    (values, groups) => {
      const next = [...values]
      let clues = count(values)
      for (const group of groups) {
        if (clues - group.length < rule.clues[0]) continue
        for (const cell of group) next[cell] = 0
        clues -= group.length
      }
      return clues < count(values) ? next : null
    },
    values => quickGrade(values, DIAGONAL, rule.tier),
  )
  let best: Found | null = null
  for (const values of boards) {
    if (count(values) > rule.clues[1]) continue
    // 대각선이 없어도 풀리는 판은 클래식과 다를 것이 없다.
    if (solveExact(values).status !== 'multiple') continue
    const found = judge(values, { kind: 'diagonal' }, rule)
    if (found) best = better(rule, best, found)
  }
  return best
}

type Edge = readonly [number, number]

/** 이웃한 두 칸의 쌍 144개 */
const EDGES: readonly Edge[] = Array.from({ length: 81 }, (_, cell) => [
  ...(cell % 9 < 8 ? [[cell, cell + 1] as const] : []),
  ...(cell < 72 ? [[cell, cell + 9] as const] : []),
]).flat()

/** 칸마다 적은 묶음 번호를 케이지로 바꾼다. 케이지는 첫 칸, 칸은 번호 순서 */
function cagesFrom(owner: readonly number[], solution: Values): Cage[] {
  const groups = new Map<number, Cage>()
  owner.forEach((group, cell) => {
    const cage = groups.get(group) ?? { id: groups.size, sum: 0, cells: [] }
    cage.sum += solution[cell]!
    cage.cells.push(cell)
    groups.set(group, cage)
  })
  return [...groups.values()]
}

/** rulesFor('killer')와 같은 규칙. 후보마다 새로 만들어야 해서 클래식의 표를 그대로 쓰고 케이지만 더한다. */
function killerRules(cages: readonly Cage[]): Rules {
  const cageOf = Array<number>(81).fill(-1)
  const peers = [...PEERS]
  cages.forEach(({ cells }, i) => {
    for (const cell of cells) {
      cageOf[cell] = i
      const more = cells.filter(other => other !== cell && !sees(cell, other))
      if (more.length) peers[cell] = [...PEERS[cell]!, ...more]
    }
  })
  return {
    ...CLASSIC,
    kind: 'killer',
    peers,
    sees: (a, b) => sees(a, b) || (a !== b && cageOf[a] === cageOf[b]),
    cages,
    cageOf,
  }
}

/** 두 숫자를 서로 바꿔도 행, 열, 박스가 그대로인 칸 묶음. [한 숫자의 칸들, 다른 숫자의 칸들] */
type Swap = readonly [readonly number[], readonly number[]]

/** 초기 숫자가 없는 묶음만 돌려준다. 초기 숫자가 있으면 바꿀 수 없다. */
function swapsOf(solution: Values, givens: Values): Swap[] {
  const swaps: Swap[] = []
  for (let a = 1; a <= 9; a++) {
    for (let b = a + 1; b <= 9; b++) {
      const left = new Set<number>()
      solution.forEach((digit, cell) => {
        if (digit === a || digit === b) left.add(cell)
      })
      for (const first of left) {
        const group = [first]
        left.delete(first)
        for (const cell of group) {
          for (const other of left) {
            if (!sees(cell, other)) continue
            left.delete(other)
            group.push(other)
          }
        }
        if (group.some(cell => givens[cell])) continue
        swaps.push([
          group.filter(cell => solution[cell] === a),
          group.filter(cell => solution[cell] === b),
        ])
      }
    }
  }
  return swaps
}

/** 한 칸짜리 케이지에서 시작해 이웃한 케이지를 합친다. 합칠수록 알려 주는 합이 줄어 어려워진다. */
function mergeCages(rule: KillerRule, random: () => number): Found | null {
  const solution = fillBoard(random)
  if (!solution) return null
  const givens = Array<number>(81).fill(0)
  const taken = Array<number>(9).fill(0)
  let count = 0
  for (const cell of shuffle(Array.from({ length: 81 }, (_, i) => i), random)) {
    if (count === rule.givens) break
    if (taken[boxOf(cell)]! * 9 > count) continue
    taken[boxOf(cell)]!++
    givens[cell] = solution[cell]!
    count++
  }
  // 두 칸씩 짝을 먼저 지어 한 칸짜리를 줄이고, 남은 이웃을 이어서 합친다.
  const paired = new Set<number>()
  const pairs: Edge[] = []
  const others: Edge[] = []
  for (const edge of shuffle([...EDGES], random)) {
    if (edge.some(cell => paired.has(cell))) others.push(edge)
    else {
      pairs.push(edge)
      for (const cell of edge) paired.add(cell)
    }
  }
  const swaps = swapsOf(solution, givens)
  const merge = (owner: readonly number[], edges: readonly Edge[]): readonly number[] | null => {
    const next = [...owner]
    let changed = false
    for (const [a, b] of edges) {
      const [from, to] = [next[b]!, next[a]!]
      if (from === to) continue
      const cells = next.flatMap((group, cell) => (group === from || group === to ? [cell] : []))
      if (cells.length > rule.maxCage) continue
      let digits = 0
      for (const cell of cells) digits |= digitToBit(solution[cell]!)
      if (popcount9(digits) < cells.length) continue
      const moved = cells.filter(cell => next[cell] === from)
      for (const cell of moved) next[cell] = to
      // 바꿔도 케이지의 합까지 그대로면 해가 둘 이상이므로 풀어 볼 것도 없이 되돌린다.
      if (swaps.some(([xs, ys]) => xs.every(x => ys.some(y => next[x] === next[y])))) {
        for (const cell of moved) next[cell] = from
        continue
      }
      changed = true
    }
    return changed ? next : null
  }
  const grade = (owner: readonly number[]): Grade =>
    quickGrade(givens, killerRules(cagesFrom(owner, solution)), rule.tier)

  const start: readonly number[] = Array.from({ length: 81 }, (_, cell) => cell)
  let best: Found | null = null
  for (const owner of harden(start, [...pairs, ...others], merge, grade)) {
    const cages = cagesFrom(owner, solution)
    if (cages.filter(cage => cage.cells.length === 1).length > rule.singles) continue
    const found = judge(givens, { kind: 'killer', cages }, rule)
    if (found) best = better(rule, best, found)
  }
  return best
}

function generate(
  seed: string,
  difficulty: Difficulty,
  candidates: number,
  maxBoards: number,
  attempt: (random: () => number) => Found | null,
): Generated {
  let best: Found | null = null
  let count = 0
  let boards = 0
  while (boards < maxBoards && count < candidates && !(best && boards >= ENOUGH_BOARDS)) {
    const found = attempt(createRandom(`${seed}:try:${boards++}`))
    if (!found) continue
    count++
    if (!best || found.last > best.last) best = found
  }
  if (!best) return { boards, puzzle: null }
  const { givens, knots, variant } = best
  return { boards, puzzle: { id: seed, version: 'v1', seed, difficulty, givens, knots, variant } }
}

/** 두 대각선에도 1~9가 한 번씩 들어가는 문제. 같은 시드는 언제나 같은 문제다. */
export function generateDiagonal(
  seed: string,
  difficulty: Difficulty,
  maxBoards = VARIANT_MAX_BOARDS,
): Generated {
  const rule = DIAGONAL_RULES[difficulty]
  const attempt = (random: () => number): Found | null => carveDiagonal(rule, random)
  return generate(seed, difficulty, rule.candidates, maxBoards, attempt)
}

/** 케이지의 합으로 푸는 문제. 같은 시드는 언제나 같은 문제다. */
export function generateKiller(
  seed: string,
  difficulty: Difficulty,
  maxBoards = VARIANT_MAX_BOARDS,
): Generated {
  const rule = KILLER_RULES[difficulty]
  const attempt = (random: () => number): Found | null => mergeCages(rule, random)
  return generate(seed, difficulty, rule.candidates, maxBoards, attempt)
}
