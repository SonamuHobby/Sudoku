import type { SolveStep, TechniqueCode } from './types.ts'

/*
 * 판의 무게. 표준 풀이의 단계마다 사람이 쓰는 시간을 더한 분이다. 근거는 docs/11 3장.
 * 실제로 걸리는 시간은 사람마다 다르므로 판끼리 견줄 때만 쓰고 화면에는 보여 주지 않는다.
 */

const SECONDS: Partial<Record<TechniqueCode, number>> = {
  FULL_HOUSE: 6,
  HIDDEN_SINGLE_BOX: 6,
  HIDDEN_SINGLE_LINE: 24,
  NAKED_SINGLE: 107,
}
/** 그 밖의 소거 기법 */
const ADVANCED = 161

export const weightOf = (path: readonly Pick<SolveStep, 'technique'>[]): number =>
  path.reduce((sum, { technique }) => sum + (SECONDS[technique] ?? ADVANCED), 0) / 60
