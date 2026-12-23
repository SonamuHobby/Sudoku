import type { PracticeSummary, Rate, StatsSummary } from '../storage/types.ts'
import { TECHNIQUES } from './techniques/index.ts'
import type { Difficulty, TechniqueCode } from './types.ts'

/** 기준은 docs/06 4장. 표본이 이보다 적으면 권하지 않는다. */
export const MIN_ATTEMPTS = 5
export const MIN_GAMES = 10
const REVIEW_BELOW = 0.6
const PURE_GAMES = 9

const LEVELS: readonly Difficulty[] = ['easy', 'medium', 'hard', 'expert', 'master']

export type Recommendation =
  /** 최근 연습에서 도움 없이 첫 시도에 맞힌 비율이 낮은 기법 */
  | { kind: 'review'; technique: TechniqueCode; rate: Rate }
  /** 힌트 없이 끝낸 판이 많아 한 단계 위를 권한다 */
  | { kind: 'step-up'; difficulty: Difficulty; next: Difficulty; rate: Rate }
  /** 기록이 모자라 추천하지 않고 기초 연습을 안내한다. attempts는 지금까지 한 연습 */
  | { kind: 'basics'; technique: TechniqueCode; attempts: number }

const share = ({ hit, total }: Rate): number => hit / total

/** 지금 기록으로 권할 한 가지. 기록은 충분한데 권할 것이 없으면 null */
export function recommend(practice: PracticeSummary, stats: StatsSummary): Recommendation | null {
  const order = (code: TechniqueCode): number => TECHNIQUES.findIndex(one => one.code === code)
  const sampled = practice.filter(({ recent }) => recent.total >= MIN_ATTEMPTS)
  const [weakest] = sampled
    .filter(({ recent }) => share(recent) < REVIEW_BELOW)
    .sort((a, b) => share(a.recent) - share(b.recent) || order(a.technique) - order(b.technique))
  if (weakest) return { kind: 'review', technique: weakest.technique, rate: weakest.recent }

  // 난이도를 직접 고르는 판만 본다. 이미 충분히 푼 난이도 가운데 가장 높은 곳이 지금 실력에 가깝다.
  const played = stats.groups
    .filter(({ mode, recentPure }) => mode === 'classic' && recentPure.total >= MIN_GAMES)
    .sort((a, b) => LEVELS.indexOf(b.difficulty) - LEVELS.indexOf(a.difficulty))
  const [top] = played
  const next = top && LEVELS[LEVELS.indexOf(top.difficulty) + 1]
  if (top && next && top.recentPure.hit >= PURE_GAMES) {
    return { kind: 'step-up', difficulty: top.difficulty, next, rate: top.recentPure }
  }
  if (sampled.length || played.length) return null

  const attemptsOf = (code: TechniqueCode): number =>
    practice.find(({ technique }) => technique === code)?.total ?? 0
  const basics = TECHNIQUES.filter(({ tier }) => tier === 1).map(({ code }) => code)
  return {
    kind: 'basics',
    technique: basics.reduce((a, b) => (attemptsOf(b) < attemptsOf(a) ? b : a)),
    attempts: practice.reduce((sum, { total }) => sum + total, 0),
  }
}
