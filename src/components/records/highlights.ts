import type { Difficulty } from '../../engine/types.ts'
import { RECENT } from '../../storage/stats.ts'
import type { RingRecord } from '../../storage/types.ts'

const WEEK_MS = 7 * 86_400_000

export interface Highlights {
  /** 지금까지의 수와 최근 7일 동안 늘어난 수 */
  completed: Count
  noHint: Count
  noMistake: Count
  /** 가장 빠른 시간과 최근 7일에 줄인 시간 */
  best: Time
  /** 최근 10판의 평균과 그 앞 10판보다 줄어든 시간. 느려졌으면 음수 */
  average: Time & { games: number; before: number }
}
interface Count {
  value: number
  added: number
}
interface Time {
  ms: number
  /** 비교할 판이 없거나 차이가 1초도 안 되면 0 */
  savedMs: number
}

const fastest = (list: readonly RingRecord[]): number =>
  list.reduce((ms, ring) => Math.min(ms, ring.elapsedMs), Infinity)
const mean = (list: readonly RingRecord[]): number =>
  list.reduce((sum, ring) => sum + ring.elapsedMs, 0) / list.length
/** 화면에는 초까지만 보이므로 1초가 안 되는 차이는 같은 시간으로 본다. */
const saved = (before: number, after: number): number => {
  const ms = before - after
  return Number.isFinite(ms) && Math.abs(ms) >= 1000 ? ms : 0
}

/** 가져온 문제는 난이도를 골라 넣을 수 있어 실력을 셀 때 뺀다. */
export const counted = (rings: readonly RingRecord[]): RingRecord[] =>
  rings.filter(ring => ring.mode !== 'custom')

/** 한 등급의 요약. rings는 이 등급에서 완주한 판을 끝난 순서로 담은 것이고 비어 있지 않아야 한다. */
export function highlightsOf(rings: readonly RingRecord[], now: Date): Highlights {
  const since = new Date(now.getTime() - WEEK_MS).toISOString()
  const isNew = (ring: RingRecord): boolean => ring.endedAt >= since
  const countOf = (fits: (ring: RingRecord) => boolean): Count => {
    const list = rings.filter(fits)
    return { value: list.length, added: list.filter(isNew).length }
  }
  const recent = rings.slice(-RECENT)
  const previous = rings.slice(-2 * RECENT, -RECENT)
  const best = fastest(rings)
  return {
    completed: countOf(() => true),
    noHint: countOf(ring => !ring.hintsUsed),
    noMistake: countOf(ring => !ring.mistakes),
    best: { ms: best, savedMs: saved(fastest(rings.filter(ring => !isNew(ring))), best) },
    average: {
      ms: mean(recent),
      savedMs: saved(mean(previous), mean(recent)),
      games: recent.length,
      before: previous.length,
    },
  }
}

/** 마지막에 푼 등급. 카드가 처음에 보여 준다. */
export const latestGrade = (rings: readonly RingRecord[]): Difficulty | undefined =>
  rings.at(-1)?.difficulty
