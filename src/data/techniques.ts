import type { Drill } from '../engine/practice.ts'
import { techniqueOf } from '../engine/techniques/index.ts'
import type { TechniqueCode, Tier } from '../engine/types.ts'
import { t, texts } from '../i18n/index.ts'
import { DRILLS } from './drills.ts'
import { VARIANT_PUZZLES } from './variants.ts'

/** 기법 도감의 한 쪽 */
export interface TechniqueGuide {
  code: TechniqueCode
  name: string
  english: string
  tier: Tier
  /** 무엇을 보고 무엇을 하는지 한 문장으로 */
  summary: string
  /** 왜 성립하는지 */
  how: string
  /** 찾는 요령 */
  lookFor: readonly string[]
  /** 킬러 기법의 예시에는 케이지(variant)가 있고, 한 수 연습은 없다 */
  example: Drill
}

/** 도감에서 이름 옆에 적는 영어 이름. 글은 문구 파일에 있다. */
const ENGLISH: Record<TechniqueCode, string> = {
  FULL_HOUSE: 'Full House',
  HIDDEN_SINGLE_BOX: 'Hidden Single',
  NAKED_SINGLE: 'Naked Single',
  HIDDEN_SINGLE_LINE: 'Hidden Single',
  POINTING_PAIR: 'Pointing',
  BOX_LINE_REDUCTION: 'Box/Line Reduction',
  NAKED_PAIR: 'Naked Pair',
  HIDDEN_PAIR: 'Hidden Pair',
  NAKED_TRIPLE: 'Naked Triple',
  HIDDEN_TRIPLE: 'Hidden Triple',
  NAKED_QUAD: 'Naked Quad',
  X_WING: 'X-Wing',
  XY_WING: 'XY-Wing',
  SWORDFISH: 'Swordfish',
  SIMPLE_COLORING: 'Simple Coloring',
  CAGE_SUM: 'Cage Sum',
  CAGE_45: 'Rule of 45',
}

/** 내장 킬러 문제를 표준 풀이로 풀다가 그 기법을 쓰는 순간. 케이지는 문제에서 가져온다. */
const CAGE_EXAMPLES: Partial<Record<TechniqueCode, Record<'puzzle' | 'values' | 'cands', string>>> = {
  CAGE_SUM: {
    puzzle: 'b1:killer:easy:01',
    values: '000004000004002005000003000006090000000000009000000000009005700000000000000000000',
    cands:
      '1b61b60030300510001a71e70e71e51e50001e10410001a51e50001f31f30d31f10510001ab1eb0eb0df0df0000df0000c109f0df0cf0df0df0d70ff0ff0e10bf0ff0001df1df0d70ff0ff0e10af0ff0ef0af0af0000af0af0000000af0af0ff0ff0d70ef0ef1e11bf1bf0af0ff0ff0d71ef0ef1e11bf1bf0af',
  },
  CAGE_45: {
    puzzle: 'b1:killer:medium:05',
    values: '618400000524000008973815624259000000300000000800000000480000000030000000092040000',
    cands:
      '0000000000001461461141541540000000001241241240410410000000000000000000000000000000000000000440440ed0cd0ed0650000280411731b21eb15b1f917300002804117713616f15f17d1450000000711771761671571751450410000711731f21e01d81f91730410000000650000e40d40f5075',
  },
}

function exampleOf(technique: TechniqueCode): Drill {
  const cage = CAGE_EXAMPLES[technique]
  if (!cage) return DRILLS.find(drill => drill.technique === technique)!
  const { puzzle: id, values, cands } = cage
  const { variant } = VARIANT_PUZZLES.find(puzzle => puzzle.id === id)!
  return { id, technique, values, cands, variant }
}

/** 쉬운 기법부터. 킬러 기법 둘은 맨 뒤에 있다. 이름과 등급은 검출기의 목록을 따른다. */
export const TECHNIQUE_GUIDES: readonly TechniqueGuide[] = (
  Object.keys(ENGLISH) as TechniqueCode[]
).map(code => {
  const { name, tier } = techniqueOf(code)
  return {
    code,
    name,
    tier,
    english: ENGLISH[code],
    summary: t(`guideText.${code}.summary`),
    how: t(`guideText.${code}.how`),
    lookFor: texts(`guideText.${code}.lookFor`),
    example: exampleOf(code),
  }
})

export const guideOf = (code: TechniqueCode): TechniqueGuide =>
  TECHNIQUE_GUIDES.find(guide => guide.code === code)!
