export type Difficulty = 'easy' | 'medium' | 'hard' | 'expert' | 'master'
export type Tier = 1 | 2 | 3 | 4 | 5

export type TechniqueCode =
  | 'FULL_HOUSE'
  | 'HIDDEN_SINGLE_BOX'
  | 'NAKED_SINGLE'
  | 'HIDDEN_SINGLE_LINE'
  | 'POINTING_PAIR'
  | 'BOX_LINE_REDUCTION'
  | 'NAKED_PAIR'
  | 'HIDDEN_PAIR'
  | 'NAKED_TRIPLE'
  | 'HIDDEN_TRIPLE'
  | 'NAKED_QUAD'
  | 'X_WING'
  | 'XY_WING'
  | 'SWORDFISH'
  | 'SIMPLE_COLORING'
  /** 킬러 전용. 클래식 기법 목록(TECHNIQUES)에는 들어가지 않는다. */
  | 'CAGE_SUM'
  | 'CAGE_45'

/** 인덱스 0~80, 값 0은 빈칸. */
export type Values = readonly number[]
/** 칸마다 9비트 후보. 채운 칸은 0. */
export type Candidates = number[]

export interface Elimination {
  cell: number
  mask: number
}

export interface Cage {
  id: number
  sum: number
  cells: number[]
}

/** 클래식이 아닌 판의 추가 규칙. 저장과 공유에 그대로 쓴다. */
export type VariantPayload = { kind: 'diagonal' } | { kind: 'killer'; cages: Cage[] }

/** 논리 풀이 한 단계. 확정이면 place, 소거면 eliminations에 내용이 있다. */
export interface SolveStep {
  technique: TechniqueCode
  /** 근거가 되는 칸 */
  cells: number[]
  /** 근거가 되는 숫자의 비트 */
  digits: number
  /** 근거를 찾은 유닛. Rules.units 인덱스 */
  units: number[]
  place?: { cell: number; digit: number }
  eliminations: Elimination[]
}

export interface Rating {
  version: 'v1'
  maxTier: Tier
  /** 표준 경로에서 소거가 이어진 구간의 수 */
  knots: number
  path: SolveStep[]
}

/** 출제할 수 있는 문제 하나. 유일해와 논리 완주를 확인한 것만 이 형태로 넘긴다. */
export interface Puzzle {
  /** 같은 문제를 식별한다. 생성한 문제는 시드, 내장 문제는 b1:easy:01 같은 번호 */
  id: string
  /** 만든 규칙의 버전. 'bundle1' | 'v1' | 'trail1' | 'custom' */
  version: string
  seed?: string
  difficulty: Difficulty
  givens: string
  /** 표준 풀이의 예상 옹이 수 */
  knots: number
  variant?: VariantPayload
}
