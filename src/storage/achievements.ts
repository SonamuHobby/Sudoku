import type { Difficulty, TechniqueCode } from '../engine/types.ts'
import { achievedDays, daysInMonth, longestStreak } from './stats.ts'
import type {
  AchievementCode,
  AchievementRecord,
  DailyRecord,
  GameRecord,
  TrailRecord,
} from './types.ts'

const LEVEL: Record<Difficulty, number> = { easy: 1, medium: 2, hard: 3, expert: 4, master: 5 }
const SPEED_MS = 180_000

/** 완주하면 함께 바뀌는 기록 */
export interface Ledger {
  dailies: readonly DailyRecord[]
  trail: readonly TrailRecord[]
  achievements: readonly AchievementRecord[]
}

type Rule = (game: GameRecord, ledger: Ledger) => boolean

/** 직접 입력한 문제는 원하는 난이도를 골라 넣을 수 있어 난이도 업적에서 뺀다. */
const graded =
  (rule: (game: GameRecord) => boolean): Rule =>
  game =>
    game.mode !== 'custom' && rule(game)

const usesWing = (game: GameRecord): boolean =>
  game.rating.path.some(step => step.technique === 'X_WING' || step.technique === 'XY_WING')

const gates = (trail: readonly TrailRecord[]): number => trail.filter(record => record.gate).length

/** 조건은 docs/06 4장 */
const RULES: Record<AchievementCode, Rule> = {
  FIRST_STEP: () => true,
  PURE_MIND_HARD: graded(
    g => LEVEL[g.difficulty] >= LEVEL.hard && g.hintsUsed === 0 && g.mistakes === 0,
  ),
  MENTAL_MATH: graded(g => LEVEL[g.difficulty] >= LEVEL.medium && !g.usedNotes),
  SPEED_BREEZE: graded(
    g => g.difficulty === 'easy' && g.elapsedMs <= SPEED_MS && g.mistakes === 0,
  ),
  WING_TAMER: graded(g => g.difficulty === 'expert' && g.hintsUsed === 0 && usesWing(g)),
  MASTER_SUMMIT: graded(g => g.difficulty === 'master'),
  DAILY_STREAK_7: (g, { dailies }) =>
    g.mode === 'daily' && longestStreak(achievedDays(dailies)) >= 7,
  DAILY_MONTH_15: (g, { dailies }) =>
    g.mode === 'daily' && daysInMonth(achievedDays(dailies), g.dailyDate!.slice(0, 7)) >= 15,
  TRAIL_HALF: (g, { trail }) => g.mode === 'trail' && gates(trail) >= 6,
  TRAIL_END: (g, { trail }) => g.mode === 'trail' && gates(trail) >= 11,
}

/** 이 완주로 처음 충족한 업적. ledger는 이 판의 오늘의 도전과 숲길 기록까지 반영한 것이다 */
export function unlockedBy(game: GameRecord, ledger: Ledger): AchievementRecord[] {
  const have = new Set(ledger.achievements.map(record => record.code))
  return (Object.keys(RULES) as AchievementCode[])
    .filter(code => !have.has(code) && RULES[code](game, ledger))
    .map(code => ({ code, unlockedAt: game.endedAt!, gameId: game.id }))
}

const untouched = (technique: TechniqueCode): TrailRecord => ({
  technique,
  lesson: false,
  boards: [false, false],
  gate: false,
  updatedAt: '',
})

/** 숲길의 판을 완주한 뒤의 정거장. 바뀌는 것이 없으면 null. 한번 통과한 것은 되돌아가지 않는다. */
export function trailAfter(before: TrailRecord | undefined, game: GameRecord): TrailRecord | null {
  const station = before ?? untouched(game.technique!)
  const [first, second] = station.boards
  const { trailStep: step, hintsUsed, endedAt } = game
  if (step === 'board1' && !first) {
    return { ...station, boards: [true, second], updatedAt: endedAt! }
  }
  if (step === 'board2' && !second) {
    return { ...station, boards: [first, true], updatedAt: endedAt! }
  }
  if (step === 'gate' && !station.gate && hintsUsed === 0) {
    return { ...station, gate: true, updatedAt: endedAt! }
  }
  return null
}

/** 한 수 배우기를 마친 뒤의 정거장. 이미 마쳤으면 null */
export const lessonAfter = (
  before: TrailRecord | undefined,
  technique: TechniqueCode,
  at: string,
): TrailRecord | null =>
  before?.lesson ? null : { ...(before ?? untouched(technique)), lesson: true, updatedAt: at }
