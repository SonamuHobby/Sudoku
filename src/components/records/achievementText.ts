import { t } from '../../i18n/index.ts'
import type { AchievementCode } from '../../storage/types.ts'

/** docs/06 4장의 순서대로 보여 준다. */
const CODES: readonly AchievementCode[] = [
  'FIRST_STEP',
  'PURE_MIND_HARD',
  'MENTAL_MATH',
  'SPEED_BREEZE',
  'WING_TAMER',
  'MASTER_SUMMIT',
  'DAILY_STREAK_7',
  'DAILY_MONTH_15',
  'TRAIL_HALF',
  'TRAIL_END',
]

export const ACHIEVEMENTS: readonly { code: AchievementCode; name: string; how: string }[] = CODES.map(
  code => ({ code, name: t(`achievement.${code}.name`), how: t(`achievement.${code}.how`) }),
)

export const achievementName = (code: AchievementCode): string =>
  ACHIEVEMENTS.find(one => one.code === code)!.name
