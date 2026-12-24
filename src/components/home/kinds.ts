import type { PuzzleKind } from '../../engine/seed.ts'
import type { Difficulty } from '../../engine/types.ts'
import { VARIANT_LEVELS } from '../../engine/variantGenerator.ts'
import { t } from '../../i18n/index.ts'
import { DIFFICULTIES } from '../common/text.ts'

export const KINDS: Record<PuzzleKind, { name: string; description?: string }> = {
  classic: { name: t('home.kind.classic.name') },
  diagonal: {
    name: t('home.kind.diagonal.name'),
    description: t('home.kind.diagonal.description'),
  },
  killer: {
    name: t('home.kind.killer.name'),
    description: t('home.kind.killer.description'),
  },
}

/** 이 종류로 새 판을 열 수 있는 등급 */
export const levelsOf = (kind: PuzzleKind): readonly Difficulty[] =>
  kind === 'classic' ? DIFFICULTIES : VARIANT_LEVELS[kind]
