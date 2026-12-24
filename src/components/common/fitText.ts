import { compareWeight, type FitPlan } from '../../engine/fit.ts'
import type { Difficulty } from '../../engine/types.ts'
import { t } from '../../i18n/index.ts'
import { GRADE } from './text.ts'

/* 맞춤이 고른 판을 알리는 말. 판만 설명하고 사람을 평가하지 않는다. */

export const PICKING = t('game.fit.picking')
/** 미리 고르지 못했다. 시작을 누르면 그때 고른다 */
export const PICK_LATER = t('game.fit.pickLater')

/** 설명 뒤에 옹이 수를 붙인다. 아직 모르면 설명만 둔다 */
export function withKnots(text: string, knots: number | undefined): string {
  if (knots === undefined) return text
  return knots
    ? t('game.fit.withKnots', { text, count: knots })
    : t('game.fit.withoutKnots', { text })
}

export function pickedText({ difficulty, up, first }: FitPlan, knots: number | undefined): string {
  if (first) return t('game.fit.first')
  const { name: grade, description } = GRADE[difficulty]
  if (!up) return withKnots(t('game.fit.picked', { grade }), knots)
  // 등급 설명까지 두 줄에 들어가야 해서 옹이가 무엇인지는 되풀이하지 않고, 없으면 말하지 않는다.
  return knots
    ? t('game.fit.upWithKnots', { grade, description, count: knots })
    : t('game.fit.up', { grade, description })
}

/** 방금 끝낸 판과 견준 다음 판 */
export const comparedText = (difficulty: Difficulty, next: number, now: number): string =>
  t(`game.fit.compared.${compareWeight(next, now)}`, { grade: GRADE[difficulty].name })
