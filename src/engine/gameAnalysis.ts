import { applyEvent, createBoard, type GameEvent } from '../state/gameModel.ts'
import type { Knot, Progress, Rate, RecentResult, Seals } from '../storage/types.ts'
import { applyStep, createState, nextStep } from './logicalSolver.ts'
import { techniqueOf } from './techniques/index.ts'
import type { Rules } from './topology.ts'
import type { Difficulty, Values } from './types.ts'

const clamp = (x: number, low: number, high: number): number => Math.min(high, Math.max(low, x))

export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = sorted.length >> 1
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
}

/** 칸마다 걸린 시간을 결의 굴곡으로 바꾼다. null은 한 번에 마무리로 채운 칸이고 중앙값으로 본다. */
function bend(gaps: readonly (number | null)[]): number[] {
  const timed = gaps.filter(gap => gap !== null)
  const mid = Math.max(timed.length ? median(timed) : 0, 250)
  const raw = gaps.map(gap =>
    gap === null ? 0 : clamp(Math.log2(Math.max(gap, 250) / mid), -1.5, 3),
  )
  const n = raw.length
  return raw.map((x, i) => (raw[(i + n - 1) % n]! + 2 * x + raw[(i + 1) % n]!) / 4)
}

/**
 * 칸마다 숫자를 놓은 시각을 결의 굴곡으로 바꾼다. 오래 걸린 칸일수록 값이 크다.
 * 같은 기록은 언제나 같은 결이 된다. 계산식은 docs/03 7.2.
 */
export function ringShape(placedAt: readonly number[]): number[] {
  const times = [...placedAt].sort((a, b) => a - b)
  return bend(times.map((time, i) => time - (i ? times[i - 1]! : 0)))
}

export interface AnalysisInput {
  givens: Values
  solution: Values
  /** 완주할 때까지의 전체 기록 */
  events: readonly GameEvent[]
  rules: Rules
}

interface Placement {
  cell: number
  at: number
  sweep: boolean
}

/** 빈칸마다 끝까지 남은 숫자를 놓은 기록을 놓은 순서로 모은다. */
function placementsOf({ givens, solution, events }: AnalysisInput): Placement[] {
  // 지웠다 다시 놓은 칸은 뺐다가 넣어서 맨 뒤로 보낸다. Map은 넣은 순서를 지킨다.
  const last = new Map<number, Placement>()
  let board = createBoard(givens)
  for (const event of events) {
    const { values } = board
    board = applyEvent(board, event)
    if (board.values === values) continue
    // 한 동작으로 여러 칸을 채웠으면 채운 순서를 따른다.
    const cells = event.type === 'change' ? event.changes.map(c => c.cell) : values.keys()
    for (const cell of cells) {
      if (board.values[cell] === values[cell]) continue
      last.delete(cell)
      const sweep = event.type === 'change' && event.kind === 'sweep'
      if (board.values[cell]) last.set(cell, { cell, at: event.at, sweep })
    }
  }
  if (board.values.some((value, cell) => value !== solution[cell])) {
    throw new Error('완주하지 않은 기록입니다')
  }
  return [...last.values()]
}

const EASY = (
  ['FULL_HOUSE', 'HIDDEN_SINGLE_BOX', 'NAKED_SINGLE', 'HIDDEN_SINGLE_LINE'] as const
).map(techniqueOf)
/**
 * 킬러는 허용 후보만으로는 거의 언제나 막혀 보인다. 케이지의 합으로 지워지는 후보를 빼고,
 * 숫자를 바로 정하는 45 규칙도 쉬운 기법으로 본다. 예상 옹이 수를 세는 기준(isKnotStep)과 같다.
 */
const EASY_KILLER = [...EASY, techniqueOf('CAGE_SUM'), techniqueOf('CAGE_45')]

/** 지금 놓인 숫자만 보고 쉬운 기법으로 놓을 칸이 하나도 없는지 */
function isStuck(values: Values, rules: Rules): boolean {
  const state = createState(values, rules)
  const techniques = rules.kind === 'killer' ? EASY_KILLER : EASY
  let step = nextStep(state, techniques)
  while (step && !step.place) {
    applyStep(state, step)
    step = nextStep(state, techniques)
  }
  return !step
}

/** 완주한 판의 결과 옹이. 같은 기록은 언제나 같은 결과다. 규칙은 docs/03 7장. */
export function analyzeGame(input: AnalysisInput): { ring: number[]; knots: Knot[] } {
  const { givens, solution, events, rules } = input
  const placements = placementsOf(input)
  const helpedAt = events.flatMap(({ type, at }) =>
    type === 'hint' || type === 'explain' || type === 'check' ? [at] : [],
  )
  const revealed = new Set(
    events.flatMap(event =>
      event.type === 'change' && event.kind === 'hint'
        ? event.changes.filter(c => c.nextValue && c.nextValue !== c.prevValue).map(c => c.cell)
        : [],
    ),
  )

  const values = [...givens]
  const knots: Knot[] = []
  let wasStuck = false
  placements.forEach(({ cell, at: toMs }, index) => {
    const stuck = isStuck(values, rules)
    if (stuck && !wasStuck) {
      const fromMs = index ? placements[index - 1]!.at : 0
      const assisted = revealed.has(cell) || helpedAt.some(at => at > fromMs && at <= toMs)
      knots.push({ fromMs, toMs, cell, digit: solution[cell]!, assisted, index })
    }
    wasStuck = stuck
    values[cell] = solution[cell]!
  })

  const ring = bend(
    placements.map(({ at, sweep }, i) => (sweep ? null : at - (i ? placements[i - 1]!.at : 0))),
  )
  return { ring, knots }
}

/** 이 판 이전에 완주한 같은 모드·난이도의 최근 시간(최대 5개)과 비교한다. */
export function sealsOf(progress: Progress, recentMs: readonly number[]): Seals {
  return {
    noHint: progress.hintsUsed === 0,
    noMistake: progress.mistakes === 0,
    beatMyPace: recentMs.length < 3 ? null : progress.elapsedMs < median(recentMs),
  }
}

const LEVELS: readonly Difficulty[] = ['easy', 'medium', 'hard', 'expert', 'master']

export interface NextPlay {
  difficulty: Difficulty
  /** 방금 푼 판보다 한 등급 위를 권한다 */
  up: boolean
  /** 근거가 된 최근 판 중 힌트를 쓰지 않은 판. 화면에 표본 수를 함께 적는다 */
  recentPure: Rate
}

/**
 * 완주 화면에서 권할 다음 판의 난이도. 최근 10판 중 9판 이상을 힌트 없이 풀었으면 한 등급 위다.
 * recent는 방금 끝낸 판을 포함해 같은 모드와 난이도에서 완주한 판을 최근 것부터 담는다.
 */
export function nextPlay(
  difficulty: Difficulty,
  recent: readonly Pick<RecentResult, 'hintsUsed'>[],
): NextPlay {
  const last = recent.slice(0, 10)
  const hit = last.filter(game => !game.hintsUsed).length
  const above = LEVELS[LEVELS.indexOf(difficulty) + 1]
  const up = above !== undefined && last.length === 10 && hit >= 9
  return { difficulty: up ? above : difficulty, up, recentPure: { hit, total: last.length } }
}
