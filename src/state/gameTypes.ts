import type { ExplainReply, HintAction, HintView } from '../engine/coachTypes.ts'
import type { Rules } from '../engine/topology.ts'
import type {
  Difficulty,
  Elimination,
  Puzzle,
  Rating,
  TechniqueCode,
  VariantPayload,
} from '../engine/types.ts'
import type { GameMode, GameResult, Track, TrailStep } from '../storage/types.ts'
import type { Board } from './gameModel.ts'
import type { SaveStatus } from './saveQueue.ts'

export interface GameInfo {
  id: string
  puzzleId: string
  /** 공유할 수 있는 시드. 직접 입력한 문제와 숲길에는 없다 */
  seed?: string
  mode: GameMode
  difficulty: Difficulty
  dailyDate?: string
  track?: Track
  technique?: TechniqueCode
  trailStep?: TrailStep
  /** 정답과 다른 숫자를 바로 알려 주는 판 */
  checked?: true
  givens: number[]
  solution: number[]
  rating: Rating
  variant?: VariantPayload
  rules: Rules
}

/** 새 판을 여는 방법. 슬롯은 모드에서 정해진다 */
export interface StartOptions {
  mode: GameMode
  /** 같은 슬롯에서 그만둘 판. 첫 입력이 저장될 때 함께 처리한다 */
  replaceId?: string
  dailyDate?: string
  track?: Track
  technique?: TechniqueCode
  trailStep?: TrailStep
}

export type Phase = 'playing' | 'paused' | 'finishing' | 'completed'
export type PauseReason = 'user' | 'away' | 'dialog'
export type OpenResult = 'opened' | 'missing' | 'damaged'

export interface HintState {
  /** 계산 중이면 null */
  view: HintView | null
  /** 직접 도전 중에 고른 후보. 도전 중이 아니면 null */
  picks: Elimination[] | null
  /** 도전 결과 안내 */
  feedback: string | null
  /** 요청을 처리하는 동안 단추를 잠근다 */
  busy: boolean
}

/** 마법봉이 찾은 다음 한 수. 계산 중이면 null */
export interface WandState {
  found: { view: HintView; action: HintAction; message: string } | null
}

/** 후보가 불가능한 이유를 묻는 중. 숫자를 고르기 전에는 reply가 null */
export interface ExplainState {
  cell: number
  reply: ExplainReply | null
}

export type SoundName =
  | 'move'
  | 'place'
  | 'note'
  | 'erase'
  | 'unit'
  | 'hint'
  | 'conflict'
  | 'clear'

/** 방금 한 동작의 연출. 화면과 소리가 구독한다. 되돌리기와 복원에는 완성 연출이 없다 */
export interface Effect {
  id: number
  /** 한 동작에 대표 음향 하나. 완주 → 충돌 → 유닛 완성 → 일반 순으로 고른다 */
  sound: SoundName
  /** 물결이 시작하는 칸 */
  cell: number
  /** 방금 완성된 유닛(Rules.units 인덱스). 중복이 있는 유닛은 넣지 않는다 */
  units: number[]
  /** 한 번에 마무리로 채운 칸을 순서대로 */
  swept: number[]
}

export interface GameState {
  /** null이면 열린 판이 없다 */
  info: GameInfo | null
  phase: Phase
  pauseReason: PauseReason | null
  board: Board
  cursor: number
  /** 메모를 함께 바꿀 빈칸들. 두 칸 이상일 때만 채운다 */
  multi: number[]
  /** 초기 숫자 칸에서 숫자 키를 눌러 잠시 강조한 숫자 */
  shownDigit: number
  memo: boolean
  /** null이면 숫자 고정이 꺼져 있고, 0이면 켰지만 아직 고르지 않았다 */
  pin: number | null
  mistakes: number
  usedNotes: boolean
  hintsUsed: number
  directReveals: number
  /** 방금 숫자를 놓은 칸. 놓는 움직임에만 쓴다 */
  lastPlaced: { cell: number; revision: number } | null
  effect: Effect | null
  save: SaveStatus
  /** 스크린리더에 알릴 말. 같은 말도 다시 읽도록 번호를 붙인다 */
  message: { id: number; text: string }
  /** 코칭 자리에 남겨 두는 말(적용 결과, 마무리 안내). 보드가 바뀌면 사라진다 */
  note: string | null
  /** 방금 힌트로 지운 후보. 메모가 없어도 보드에 잠시 표시하고, 보드가 바뀌면 사라진다 */
  eliminated: Elimination[]
  hint: HintState | null
  explain: ExplainState | null
  wand: WandState | null
  /** 완주한 판의 결과 */
  result: GameResult | null
  /** 완주했을 때 비교한 이전 기록의 수. 내 기록 도장까지 남은 판을 알릴 때 쓴다 */
  paceSamples: number

  startNew(puzzle: Puzzle, options: StartOptions): void
  open(id: string): Promise<OpenResult>
  /** 저장이 끝나면 판을 닫는다. 저장하지 못하면 판을 그대로 두고 false */
  leave(): Promise<boolean>
  elapsed(): number
  pause(reason: PauseReason): void
  resume(): void
  heartbeat(): void
  /** 쌓인 저장이 끝날 때까지 기다린다. 창을 닫기 전에 쓴다 */
  settle(): Promise<'saved' | 'failed' | 'conflict'>
  retrySave(): void
  reload(): Promise<OpenResult>

  inputDigit(digit: number, invert?: boolean): void
  applyPin(): void
  clickCell(cell: number): void
  toggleCandidate(cell: number, digit: number): void
  /** 숫자 고정과 관계없이 이 칸에 넣는다. 메모 모드면 메모로 적는다 */
  putDigit(cell: number, digit: number): void
  erase(): void
  fillNotes(): void
  undo(): void
  redo(): void
  toggleMemo(): void
  togglePin(): void

  /** 힌트를 연다. 이미 열려 있으면 다음 단계로 간다. 3단계에서는 아무 일도 하지 않는다 */
  requestHint(): Promise<void>
  showHintStage(stage: 1 | 2 | 3): Promise<void>
  /** 도전 중이면 도전만 끝내고, 아니면 힌트를 닫는다 */
  closeHint(): void
  /** 3단계 후보 지우기에서 지울 후보를 직접 고르기 시작한다 */
  startChallenge(): void
  togglePick(cell: number, digit: number): void
  submitChallenge(): Promise<void>
  /** 4단계. 단추를 눌렀을 때만 부른다 */
  applyHint(): Promise<void>
  /** 다음 한 수를 답까지 미리 보여 준다. 보이는 동안 다시 부르면 그 수를 둔다 */
  useWand(): Promise<void>
  /** 이 후보가 불가능한 이유를 묻기 시작한다. 다시 부르면 닫는다 */
  toggleExplain(): void
  askWhy(digit: number): Promise<void>

  /** 빈칸이 9개 이하일 때 단일 후보만 이어서 끝까지 채운다 */
  finishSweep(): void
  saveCheckpoint(name: string): void
  restoreCheckpoint(id: number): void

  setCursor(cell: number): void
  moveCursor(rows: number, cols: number, extend: boolean): void
  selectRange(from: number, to: number): void
  toggleSelected(cell: number): void
  clearSelection(): void
}
