import type { Difficulty } from '../engine/types.ts'
import type { GameMode, Progress, RingRecord } from './types.ts'

/*
 * 솔방울과 칭호. 따로 저장하지 않고 완주한 기록에서 언제나 다시 계산한다.
 * 지난 판도 그대로 세어지고, 백업을 가져와도 기록과 어긋나지 않는다.
 */

interface Reward {
  /** 완주하면 받는 수 */
  base: number
  noHint: number
  noMistake: number
}

const REWARD: Record<Difficulty, Reward> = {
  easy: { base: 10, noHint: 3, noMistake: 2 },
  medium: { base: 20, noHint: 6, noMistake: 4 },
  hard: { base: 35, noHint: 10, noMistake: 7 },
  expert: { base: 60, noHint: 18, noMistake: 12 },
  master: { base: 100, noHint: 30, noMistake: 20 },
}
const CHALLENGE: Partial<Record<GameMode, number>> = { daily: 10, weekly: 30, monthly: 60 }
/** 가져온 문제는 쉬운 것을 골라 넣을 수 있어 등급과 상관없이 같은 수만 준다. */
const CUSTOM: Reward = { base: 5, noHint: 0, noMistake: 0 }

function rewardOf(mode: GameMode, difficulty: Difficulty): Reward {
  if (mode === 'custom') return CUSTOM
  const { base, noHint, noMistake } = REWARD[difficulty]
  return { base: base + (CHALLENGE[mode] ?? 0), noHint, noMistake }
}

type Finished = Pick<Progress, 'hintsUsed' | 'mistakes'> & {
  mode: GameMode
  difficulty: Difficulty
  checked?: true
}

/**
 * 완주한 한 판의 솔방울. 틀린 숫자를 바로 알려 준 판은 실수 한 번마다 10%씩, 많아도 절반까지 깎는다.
 * 스스로 찾는 판은 깎지 않는다.
 */
export function conesOf({ mode, difficulty, hintsUsed, mistakes, checked }: Finished): number {
  const { base, noHint, noMistake } = rewardOf(mode, difficulty)
  const full = base + (hintsUsed ? 0 : noHint) + (mistakes ? 0 : noMistake)
  return checked ? Math.round((full * Math.max(5, 10 - mistakes)) / 10) : full
}

export interface Prospect {
  /** 지금대로 끝내면 늘어나는 솔방울 */
  gain: number
  /** 실수가 없었다면 더 얻는 수. 스스로 찾는 판에서만 */
  bonus: number
  /** 실수로 줄어든 수. 바로 알려 주는 판에서만 */
  lost: number
}

/**
 * 풀고 있는 판에서 얻을 솔방울. best는 같은 문제로 이미 받은 수.
 * 스스로 찾는 판에서는 실수했는지에 따라 값이 달라지면 정답을 알려 주는 셈이므로, 언제나 실수한 것으로 센다.
 */
export function prospectOf(game: Finished, best: number): Prospect {
  const clean = conesOf({ ...game, mistakes: 0 })
  const now = conesOf({ ...game, mistakes: game.checked ? game.mistakes : 1 })
  const gain = Math.max(0, now - best)
  const missed = Math.max(0, clean - best) - gain
  return { gain, bonus: game.checked ? 0 : missed, lost: game.checked ? missed : 0 }
}

export interface ConeCount {
  total: number
  /** 마지막에 완주한 판과 그 판으로 늘어난 수 */
  last: { gameId: string; gained: number } | null
}

/**
 * 완주한 순서로 받은 판에서 모은 솔방울을 센다. 같은 문제는 가장 많이 받은 한 번만 센다.
 * 답을 아는 문제를 되풀이해 칭호를 올릴 수 없고, 더 잘 풀면 늘어난 만큼 받는다.
 */
export function conesFrom(
  finished: readonly (Finished & Pick<RingRecord, 'id' | 'puzzleId'>)[],
): ConeCount {
  const best = new Map<string, number>()
  let total = 0
  let last: ConeCount['last'] = null
  for (const game of finished) {
    const before = best.get(game.puzzleId) ?? 0
    const gained = Math.max(0, conesOf(game) - before)
    best.set(game.puzzleId, before + gained)
    total += gained
    last = { gameId: game.id, gained }
  }
  return { total, last }
}

/** 같은 문제로 이미 받은 솔방울 */
export const bestOf = (
  finished: readonly (Finished & Pick<RingRecord, 'puzzleId'>)[],
  puzzleId: string,
): number =>
  finished.reduce((most, game) => (game.puzzleId === puzzleId ? Math.max(most, conesOf(game)) : most), 0)

export interface Title {
  name: string
  /** 이 칭호를 받는 데 필요한 솔방울 */
  cones: number
}

export const TITLES: readonly Title[] = [
  { name: '씨앗', cones: 0 },
  { name: '뿌리', cones: 30 },
  { name: '새싹', cones: 100 },
  { name: '떡잎', cones: 220 },
  { name: '묘목', cones: 400 },
  { name: '어린 소나무', cones: 700 },
  { name: '푸른 소나무', cones: 1200 },
  { name: '곧은 소나무', cones: 2000 },
  { name: '굳센 소나무', cones: 3200 },
  { name: '큰 소나무', cones: 5000 },
  { name: '노송', cones: 8000 },
  { name: '천년송', cones: 12000 },
]

export interface Growth {
  total: number
  /** TITLES에서 몇 번째인지 */
  step: number
  title: Title
  /** 마지막 칭호면 null */
  next: Title | null
  /** 다음 칭호까지 남은 솔방울 */
  left: number
  /** 이 칭호에서 다음 칭호까지 온 만큼(0~1) */
  progress: number
}

export function growthOf(total: number): Growth {
  const step = TITLES.findLastIndex(({ cones }) => cones <= total)
  const title = TITLES[step]!
  const next = TITLES[step + 1] ?? null
  return {
    total,
    step,
    title,
    next,
    left: next ? next.cones - total : 0,
    progress: next ? (total - title.cones) / (next.cones - title.cones) : 1,
  }
}

/** 이 등급을 몇 판 완주하면 확실히 닿는지. 힌트를 쓰고 실수가 아무리 많아도 받는 수로만 센다 */
export function gamesToReach(left: number, difficulty: Difficulty, checked = false): number {
  const least = { mode: 'classic', difficulty, hintsUsed: 1, mistakes: 10 } as const
  return Math.ceil(left / conesOf(checked ? { ...least, checked } : least))
}
