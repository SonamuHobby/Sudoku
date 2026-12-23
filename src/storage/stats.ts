import { DAY_TRACKS, periodEnd } from '../engine/seed.ts'
import type { Difficulty, TechniqueCode } from '../engine/types.ts'
import type {
  DailyRecord,
  GameMode,
  GameRecord,
  PracticeAttempt,
  PracticeSummary,
  Rate,
  RecentResult,
  StatsGroup,
  StatsSummary,
} from './types.ts'

/** 판에서 채점 결과를 뺀 것. 저장소가 풀이 경로를 읽지 않고도 요약을 만들 수 있게 나눈다 */
export type GameFields = Omit<GameRecord, 'rating'>

/** 최근 기록으로 셈할 때 쓰는 최대 판 수와 연습 횟수 */
export const RECENT = 10

const MODES: readonly GameMode[] = [
  'classic',
  'daily',
  'weekly',
  'monthly',
  'trail',
  'custom',
  'diagonal',
  'killer',
]
const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard', 'expert', 'master']

/** IndexedDB 키와 같은 순서로 비교한다. localeCompare는 순서가 다르다. */
export const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

/** 완주한 순서. 같은 시각이면 ID 순서로, IndexedDB 색인과 같게 맞춘다 */
export const byEnd = (a: GameFields, b: GameFields): number =>
  compareText(a.endedAt!, b.endedAt!) || compareText(a.id, b.id)

/** 시각을 현지 날짜로 바꾸는 유일한 곳. 저장한 시각은 UTC ISO 문자열이다 */
export function localDateOf(at: Date | string): string {
  const date = new Date(at)
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map(part => String(part).padStart(2, '0'))
    .join('-')
}

const shiftDay = (date: string, days: number): string =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10)

/** 분모가 0이면 기록 없음(null) */
export const ratio = ({ hit, total }: Rate): number | null => (total ? hit / total : null)

/** 완주율. 진행 중인 판은 세지 않는다 */
export const completionRate = ({ completed, abandoned }: StatsGroup): number | null =>
  ratio({ hit: completed, total: completed + abandoned })

const least = (values: readonly number[]): number | null =>
  values.length ? values.reduce((a, b) => Math.min(a, b)) : null

const rate = <T>(list: readonly T[], hit: (item: T) => boolean): Rate => ({
  hit: list.filter(hit).length,
  total: list.length,
})

export const toRecent = (game: GameFields): RecentResult => ({
  id: game.id,
  endedAt: game.endedAt!,
  elapsedMs: game.elapsedMs,
  mistakes: game.mistakes,
  hintsUsed: game.hintsUsed,
  directReveals: game.directReveals,
  usedNotes: game.usedNotes,
})

export function summarize(games: readonly GameFields[]): StatsSummary {
  const groups = MODES.flatMap(mode =>
    DIFFICULTIES.flatMap((difficulty): StatsGroup[] => {
      const started = games.filter(g => g.mode === mode && g.difficulty === difficulty)
      if (!started.length) return []
      const completed = started.filter(g => g.status === 'completed').sort(byEnd)
      const recent = completed.slice(-RECENT)
      const pure = completed.filter(g => g.hintsUsed === 0)
      return [
        {
          mode,
          difficulty,
          started: started.length,
          active: started.filter(g => g.status === 'active').length,
          completed: completed.length,
          abandoned: started.filter(g => g.status === 'abandoned').length,
          bestMs: least(completed.map(g => g.elapsedMs)),
          bestPureMs: least(pure.map(g => g.elapsedMs)),
          recentAvgMs: ratio({
            hit: recent.reduce((sum, g) => sum + g.elapsedMs, 0),
            total: recent.length,
          }),
          recentCount: recent.length,
          noMistake: completed.filter(g => g.mistakes === 0).length,
          noHint: pure.length,
          recentPure: rate(recent, g => g.hintsUsed === 0),
          recentDirect: rate(recent, g => g.directReveals > 0),
        },
      ]
    }),
  )
  return { groups }
}

/** 도전을 완주한 뒤의 기록. finishedOn은 완주 당시의 현지 날짜 */
export function dailyAfter(
  before: DailyRecord | undefined,
  game: GameRecord,
  finishedOn: string,
): DailyRecord {
  const date = game.dailyDate!
  const last = periodEnd(date, game.track!)
  // 마지막 날 시작해 자정을 넘겨 끝낸 판도 그 기간의 기록이다.
  const overnight = finishedOn === shiftDay(last, 1) && localDateOf(game.startedAt) === last
  const onDay = (finishedOn >= date && finishedOn <= last) || overnight
  const pure = [before?.bestPureMs, game.hintsUsed === 0 ? game.elapsedMs : null]
  return {
    date,
    track: game.track!,
    completions: (before?.completions ?? 0) + 1,
    bestMs: Math.min(before?.bestMs ?? Infinity, game.elapsedMs),
    bestPureMs: least(pure.filter(ms => typeof ms === 'number')),
    onDay: onDay || !!before?.onDay,
    firstEndedAt: before?.firstEndedAt ?? game.endedAt!,
  }
}

/**
 * 그날 안에 오늘의 도전을 완주한 날짜. 두 트랙을 모두 풀어도 하루로 세고,
 * 지난 날짜 재도전과 주간, 월간 도전은 뺀다.
 */
export const achievedDays = (records: readonly DailyRecord[]): string[] =>
  [
    ...new Set(
      records
        .filter(({ onDay, track }) => onDay && DAY_TRACKS.includes(track))
        .map(({ date }) => date),
    ),
  ].sort(compareText)

/** 가장 길게 이어진 일수. days는 achievedDays의 결과 */
export function longestStreak(days: readonly string[]): number {
  let best = 0
  let run = 0
  days.forEach((day, i) => {
    run = i && days[i - 1] === shiftDay(day, -1) ? run + 1 : 1
    best = Math.max(best, run)
  })
  return best
}

/** 지금 이어지고 있는 일수. 오늘 아직 풀지 않았으면 어제까지 이어진 일수다 */
export function currentStreak(days: readonly string[], today: string): number {
  const done = new Set(days)
  let day = done.has(today) ? today : shiftDay(today, -1)
  let count = 0
  for (; done.has(day); day = shiftDay(day, -1)) count++
  return count
}

/** 한 달(YYYY-MM)에 달성한 일수 */
export const daysInMonth = (days: readonly string[], yearMonth: string): number =>
  days.filter(day => day.startsWith(`${yearMonth}-`)).length

export function practiceSummary(attempts: readonly PracticeAttempt[]): PracticeSummary {
  const groups = new Map<TechniqueCode, PracticeAttempt[]>()
  for (const attempt of attempts) {
    groups.set(attempt.technique, [...(groups.get(attempt.technique) ?? []), attempt])
  }
  return [...groups]
    .sort(([a], [b]) => compareText(a, b))
    .map(([technique, list]) => {
      const recent = list
        .sort((a, b) => compareText(a.completedAt, b.completedAt) || compareText(a.id, b.id))
        .slice(-RECENT)
      return {
        technique,
        total: list.length,
        recent: rate(recent, attempt => attempt.firstTry && !attempt.assisted),
      }
    })
}
