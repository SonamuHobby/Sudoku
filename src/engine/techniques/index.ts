import { t } from '../../i18n/index.ts'
import type { Rules } from '../topology.ts'
import type { TechniqueCode, Tier } from '../types.ts'
import { cage45, cageSum } from './cages.ts'
import { swordfish, xWing } from './fishes.ts'
import { boxLineReduction, pointingPair } from './intersections.ts'
import type { Finder } from './shared.ts'
import { fullHouse, hiddenSingleBox, hiddenSingleLine, nakedSingle } from './singles.ts'
import { hiddenPair, hiddenTriple, nakedPair, nakedQuad, nakedTriple } from './subsets.ts'
import { simpleColoring, xyWing } from './wings.ts'

export type { Finder, LogicState } from './shared.ts'

export interface Technique {
  code: TechniqueCode
  tier: Tier
  name: string
  find: Finder
}

const named = (list: readonly Omit<Technique, 'name'>[]): readonly Technique[] =>
  list.map(technique => ({ ...technique, name: t(`technique.${technique.code}`) }))

/** 쉬운 기법부터. 이 순서가 표준 경로를 결정하므로 바꾸면 채점 버전을 올린다. */
export const TECHNIQUES = named([
  { code: 'FULL_HOUSE', tier: 1, find: fullHouse },
  { code: 'HIDDEN_SINGLE_BOX', tier: 1, find: hiddenSingleBox },
  { code: 'NAKED_SINGLE', tier: 1, find: nakedSingle },
  { code: 'HIDDEN_SINGLE_LINE', tier: 2, find: hiddenSingleLine },
  { code: 'POINTING_PAIR', tier: 2, find: pointingPair },
  { code: 'BOX_LINE_REDUCTION', tier: 3, find: boxLineReduction },
  { code: 'NAKED_PAIR', tier: 3, find: nakedPair },
  { code: 'HIDDEN_PAIR', tier: 3, find: hiddenPair },
  { code: 'NAKED_TRIPLE', tier: 3, find: nakedTriple },
  { code: 'HIDDEN_TRIPLE', tier: 4, find: hiddenTriple },
  { code: 'NAKED_QUAD', tier: 4, find: nakedQuad },
  { code: 'X_WING', tier: 4, find: xWing },
  { code: 'XY_WING', tier: 4, find: xyWing },
  { code: 'SWORDFISH', tier: 5, find: swordfish },
  { code: 'SIMPLE_COLORING', tier: 5, find: simpleColoring },
])

/** 킬러에만 더하는 기법. 클래식과 대각선은 TECHNIQUES만 쓴다. */
export const KILLER_TECHNIQUES = named([
  { code: 'CAGE_SUM', tier: 1, find: cageSum },
  { code: 'CAGE_45', tier: 2, find: cage45 },
])

/** 케이지 합은 한 칸 후보 다음, 45 규칙은 숫자를 바로 정하므로 소거 기법보다 먼저 찾는다. */
const KILLER_ORDER: readonly Technique[] = [
  ...TECHNIQUES.slice(0, 3),
  KILLER_TECHNIQUES[0]!,
  TECHNIQUES[3]!,
  KILLER_TECHNIQUES[1]!,
  ...TECHNIQUES.slice(4),
]

/** 규칙에 맞는 기법을 쉬운 순서로. 표준 풀이와 힌트가 같은 목록을 쓴다. */
export const techniquesFor = ({ kind }: Rules): readonly Technique[] =>
  kind === 'killer' ? KILLER_ORDER : TECHNIQUES

export const techniqueOf = (code: TechniqueCode): Technique =>
  KILLER_ORDER.find(technique => technique.code === code)!
