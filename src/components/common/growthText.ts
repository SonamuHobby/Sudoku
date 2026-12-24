import { numberText, t } from '../../i18n/index.ts'
import { gamesToReach, type Growth } from '../../storage/growth.ts'
import type { PersistedSettings } from '../../storage/types.ts'
import { GRADE } from './text.ts'

/** 한 판, 열 판, 11판 */
export const gamesText = (count: number): string => t('growth.games', { count: numberText(count) })

export const conesText = (count: number): string => t('growth.cones', { count: numberText(count) })

/** 칭호 앞에 붙이는 말. 이름을 정했으면 누구의 기록인지 알린다 */
export const ownerText = (name: string): string =>
  name ? t('growth.owner', { name }) : t('growth.ownerless')

/** 다음 칭호까지 남은 양과, 그만큼을 채울 판 수 */
export function nextTitleText(
  { next, left }: Growth,
  { lastDifficulty: difficulty, checkAnswers }: Pick<PersistedSettings, 'lastDifficulty' | 'checkAnswers'>,
): [left: string, games: string] {
  if (!next) return [t('growth.last'), '']
  return [
    t('growth.next', { title: next.name, cones: conesText(left) }),
    t('growth.reach', {
      grade: GRADE[difficulty].name,
      games: gamesText(gamesToReach(left, difficulty, checkAnswers)),
    }),
  ]
}
