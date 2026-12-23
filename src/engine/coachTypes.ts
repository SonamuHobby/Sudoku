import type { Elimination, SolveStep, TechniqueCode, Values, VariantPayload } from './types.ts'

/** 힌트를 계산할 보드. 사용자의 메모는 넣지 않는다. */
export interface CoachBoard {
  sessionId: string
  /** 보드가 바뀔 때마다 증가하는 번호. 늦은 응답을 버리는 데 쓴다 */
  revision: number
  givens: Values
  values: Values
  /** 직접 도전이나 적용으로 증명한 소거 */
  proofs: readonly SolveStep[]
  variant?: VariantPayload
}

export type HintStage = 1 | 2 | 3

/** 보드 위에 그리는 연결선. 강한 연결은 실선, 약한 연결은 점선 */
export interface HintLink {
  from: number
  to: number
  strong: boolean
}

/**
 * 한 단계에서 화면에 보여도 되는 내용만 담는다.
 * 확정할 칸과 숫자를 함께 알 수 있는 정보나 소거 대상 목록은 어느 단계에도 넣지 않는다.
 */
export interface HintView {
  sessionId: string
  revision: number
  /** 같은 보드의 같은 근거는 언제나 같은 값이다. 내용을 알아볼 수 없는 문자열 */
  hintId: string
  stage: HintStage
  /** place: 숫자 놓기, eliminate: 후보 지우기, fix: 잘못 놓은 숫자 고치기 */
  kind: 'place' | 'eliminate' | 'fix'
  title: string
  message: string
  /** Rules.units 인덱스 */
  units: number[]
  /** 킬러의 케이지 인덱스 */
  cages: number[]
  focusCells: number[]
  /** 근거가 되는 숫자의 비트. 알려도 되는 단계에만 넣는다 */
  focusDigits?: number
  technique?: TechniqueCode
  links: HintLink[]
  /** 후보 지우기의 3단계에만. 직접 도전에서 고를 수 있는 현재 논리 후보 81개 */
  cands?: number[]
}

export type HintAction =
  | { kind: 'PLACE_DIGIT'; cell: number; digit: number }
  | { kind: 'ELIMINATE_NOTES'; targets: Elimination[]; proof: SolveStep }
  | { kind: 'FIX_ERROR'; cell: number }

export type OpenReply =
  | { status: 'ok'; view: HintView }
  /** 지금 상태에서 지원 기법으로 성립하는 단계를 찾지 못했다 */
  | { status: 'none'; message: string }

export type AttemptReply =
  /** 고른 후보가 모두 이 근거로 지워진다. 보드에 한 동작으로 반영한다 */
  | { status: 'correct'; action: HintAction; message: string }
  /** 고른 것은 맞지만 남은 대상이 있다. 개수나 위치는 알리지 않는다 */
  | { status: 'partial'; message: string }
  | { status: 'wrong'; message: string }
  | { status: 'stale' }

export type ApplyReply = { status: 'ok'; action: HintAction; message: string } | { status: 'stale' }

export interface ExplainReply {
  sessionId: string
  revision: number
  cell: number
  digit: number
  /** false면 지금 단계에서는 배제할 수 없다. 정답이라는 뜻이 아니다 */
  excluded: boolean
  message: string
  units: number[]
  focusCells: number[]
}

/** 상태 저장소는 이 계약만 쓴다. 앱에서는 Worker가, 단위 테스트에서는 같은 프로세스의 구현이 응답한다. */
export interface CoachApi {
  /** 가장 쉬운 단계를 찾아 1단계를 보여 준다. */
  open(board: CoachBoard): Promise<OpenReply>
  show(hintId: string, stage: HintStage): Promise<HintView | null>
  /** 직접 도전에서 고른 후보를 채점한다. 보드는 바꾸지 않는다. */
  attempt(hintId: string, board: CoachBoard, targets: Elimination[]): Promise<AttemptReply>
  /** 4단계. 현재 보드에서 근거를 다시 확인한 뒤에만 내용을 돌려준다. */
  apply(hintId: string, board: CoachBoard): Promise<ApplyReply>
  explain(board: CoachBoard, cell: number, digit: number): Promise<ExplainReply>
}
