import type { PuzzleKind } from '../../engine/seed.ts'
import type { Difficulty } from '../../engine/types.ts'
import { VARIANT_LEVELS } from '../../engine/variantGenerator.ts'
import { DIFFICULTIES } from '../common/text.ts'

export const KINDS: Record<PuzzleKind, { name: string; description?: string }> = {
  classic: { name: '클래식' },
  diagonal: { name: '대각선', description: '두 대각선에도 1부터 9까지 한 번씩 들어갑니다.' },
  killer: {
    name: '킬러',
    description: '점선으로 묶은 칸의 합이 적혀 있습니다. 한 묶음에 같은 숫자는 없습니다.',
  },
}

/** 이 종류로 새 판을 열 수 있는 등급 */
export const levelsOf = (kind: PuzzleKind): readonly Difficulty[] =>
  kind === 'classic' ? DIFFICULTIES : VARIANT_LEVELS[kind]
