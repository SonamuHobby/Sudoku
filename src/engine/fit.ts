import type { Difficulty } from './types.ts'

/*
 * 맞춤 판. 지금까지 끝낸 판에서 그 사람에게 알맞은 등급과 무게를 정한다. 근거와 모의 시험은 docs/11.
 * 결과를 저장하지 않고 언제나 기록에서 다시 계산하므로, 다른 PC의 기록을 합쳐도 같은 답이 나온다.
 */

/** 클래식 규칙으로 끝낸 판. 완주했거나 그만둔 것 */
export interface FitGame {
  id: string
  puzzleId: string
  difficulty: Difficulty
  completed: boolean
  endedAt: string
  elapsedMs: number
  hintsUsed: number
  mistakes: number
  /** 틀린 숫자를 바로 알려 주는 판 */
  checked?: true
  /** weightOf로 잰 분 */
  weight: number
}

export interface FitPlan {
  difficulty: Difficulty
  /** 원하는 무게(분) */
  weight: number
  /** 아직 혼자 풀어 보지 못한 한 단계 위의 등급 */
  up: boolean
  /** 근거로 삼을 기록이 하나도 없다 */
  first: boolean
}

const LEVELS: readonly Difficulty[] = ['easy', 'medium', 'hard', 'expert', 'master']
/** 등급마다 300판을 만들어 양끝 5%를 뺀 무게(분) */
const RANGE: Record<Difficulty, readonly [low: number, high: number]> = {
  easy: [4.4, 6.2],
  medium: [5.4, 17.2],
  hard: [15.1, 36.6],
  expert: [15.3, 42.9],
  master: [19.1, 43.8],
}

/** 식에서 혼자 풀 확률의 목표. 모의 시험에서 실제로 혼자 푼 비율은 76~80%였다 */
const TARGET = 0.85
const SPREAD = 0.6
/** 목표 확률이 되려면 힘이 판의 무게보다 이만큼 커야 한다 */
const MARGIN = SPREAD * Math.log(TARGET / (1 - TARGET))
/** 가운데쯤의 중급 */
const START_MINUTES = 9.2
/** 한 번도 고전하지 않은 동안 한 판마다 적어도 이만큼 올린다. 무게로 약 1.3배 */
const CLIMB = 0.4
/** 이보다 일찍 그만둔 판은 잘못 눌렀거나 마음이 바뀐 것으로 본다 */
const TRIED_MS = 180_000
/** 한 단계 위의 판을 섞는 간격 */
const UP_EVERY = 4

interface Outcome {
  level: number
  weight: number
  /** 혼자 풀면 1, 도움을 받으면 0.5, 그만두면 0 */
  score: number
}

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)
const byEnd = (a: FitGame, b: FitGame): number => compare(a.endedAt, b.endedAt) || compare(a.id, b.id)

/** 같은 문제는 한 번만 센다. 처음 완주한 시도를 쓰고, 그 전에 그만둔 적이 있으면 혼자 푼 것으로 보지 않는다. */
function outcomesOf(games: readonly FitGame[]): Outcome[] {
  const attempts = new Map<string, FitGame[]>()
  for (const game of [...games].sort(byEnd)) {
    if (!game.completed && game.elapsedMs < TRIED_MS) continue
    const list = attempts.get(game.puzzleId)
    if (list) list.push(game)
    else attempts.set(game.puzzleId, [game])
  }
  return [...attempts.values()]
    .map(list => {
      const game = list.find(one => one.completed) ?? list[0]!
      const helped = game.hintsUsed > 0 || (game.checked === true && game.mistakes >= 3)
      const alone = !helped && game === list[0]
      return { game, score: game.completed ? (alone ? 1 : 0.5) : 0 }
    })
    .sort((a, b) => byEnd(a.game, b.game))
    .map(({ game, score }) => ({
      level: LEVELS.indexOf(game.difficulty),
      weight: Math.log2(game.weight),
      score,
    }))
}

const distance = (level: number, minutes: number): number => {
  const [low, high] = RANGE[LEVELS[level]!]
  return Math.max(low - minutes, minutes - high, 0)
}

export function fitPlan(games: readonly FitGame[]): FitPlan {
  const outcomes = outcomesOf(games)
  let power = Math.log2(START_MINUTES) + MARGIN
  /** 혼자 완주한 최고 등급 */
  let solo = -1
  let struggled = false
  outcomes.forEach(({ level, weight, score }, i) => {
    const expected = 1 / (1 + Math.exp(-(power - weight) / SPREAD))
    let step = Math.max(0.2, 0.9 / (1 + i / 4)) * (score - expected)
    if (score === 1) solo = Math.max(solo, level)
    else struggled = true
    if (!struggled) step = Math.max(step, CLIMB)
    power += step
  })

  const minutes = 2 ** (power - MARGIN)
  const cap = Math.min(LEVELS.length - 1, Math.max(1, solo + 1))
  const allowed = LEVELS.map((_, level) => level).slice(0, cap + 1)
  const near = Math.min(...allowed.map(level => distance(level, minutes)))
  const fitting = allowed.filter(level => distance(level, minutes) === near)
  const known = fitting.filter(level => level <= solo)
  const wait = struggled && (outcomes.length + 1) % UP_EVERY !== 0 && known.length > 0
  const level = (wait ? known : fitting).at(-1)!
  const [low, high] = RANGE[LEVELS[level]!]
  return {
    difficulty: LEVELS[level]!,
    weight: Math.min(high, Math.max(low, minutes)),
    up: solo >= 0 && level > solo,
    first: outcomes.length === 0,
  }
}

/** 이번 판과 견준 다음 판의 무게 */
export function compareWeight(next: number, now: number): 'harder' | 'similar' | 'lighter' {
  if (next > now * 1.1) return 'harder'
  return next < now * 0.9 ? 'lighter' : 'similar'
}
