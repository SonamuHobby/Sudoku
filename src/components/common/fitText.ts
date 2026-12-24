import { compareWeight, type FitPlan } from '../../engine/fit.ts'
import type { Difficulty } from '../../engine/types.ts'
import { GRADE } from './text.ts'

/* 맞춤이 고른 판을 알리는 말. 판만 설명하고 사람을 평가하지 않는다. */

export const PICKING = '지금까지 푼 기록에 맞춰 고르고 있습니다.'
/** 미리 고르지 못했다. 시작을 누르면 그때 고른다 */
export const PICK_LATER = '지금까지 푼 기록에 맞춰 판을 고릅니다.'

/** 설명 뒤에 붙이는 옹이 수. 아직 모르면 빈 글자 */
export function knotText(knots: number | undefined): string {
  if (knots === undefined) return ''
  return knots
    ? ` 막히는 구간인 옹이는 모두 ${knots}개입니다.`
    : ' 막히는 구간 없이 끝까지 이어집니다.'
}

export function pickedText({ difficulty, up, first }: FitPlan, knots: number | undefined): string {
  if (first) return '첫 판은 중급으로 시작합니다. 푸는 대로 다음 판을 맞춰 갑니다.'
  const { name, description } = GRADE[difficulty]
  if (!up) return `지금까지 푼 기록에 맞춰 ${name} 판을 골랐습니다.${knotText(knots)}`
  // 등급 설명까지 두 줄에 들어가야 해서 옹이가 무엇인지는 되풀이하지 않고, 없으면 말하지 않는다.
  const count = knots ? ` 옹이는 모두 ${knots}개입니다.` : ''
  return `한 단계 위인 ${name} 판입니다. ${description}${count}`
}

const THAN_THIS = {
  harder: '이번보다 조금 더 어려운',
  similar: '이번과 비슷한',
  lighter: '이번보다 조금 더 가벼운',
}

/** 방금 끝낸 판과 견준 다음 판 */
export const comparedText = (difficulty: Difficulty, next: number, now: number): string =>
  `${THAN_THIS[compareWeight(next, now)]} ${GRADE[difficulty].name} 판을 골랐습니다.`
