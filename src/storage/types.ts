import type { HintStage } from '../engine/coachTypes.ts'
import type { Difficulty, Puzzle, Rating, TechniqueCode, VariantPayload } from '../engine/types.ts'
import type { Track } from '../engine/seed.ts'
import type { GameEvent } from '../state/gameModel.ts'

export type { Track }
export type GameMode =
  | 'classic'
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'trail'
  | 'custom'
  | 'diagonal'
  | 'killer'
export type ThemeId =
  | 'pine'
  | 'paper'
  | 'clean'
  | 'sunset'
  | 'sea'
  | 'blossom'
  | 'night'
  | 'contrast'
/** 보드 숫자의 크기 */
export type DigitSize = 'small' | 'normal' | 'large'
/** 숲길 정거장의 판 두 개와 관문 */
export type TrailStep = 'board1' | 'board2' | 'gate'

export interface Snapshot {
  version: 1
  /** 81자. 0은 빈칸 */
  values: string
  notes: number[]
  boardRevision: number
  memo: boolean
  /** 숫자 고정을 켰는지와 고정한 숫자. 고르기 전이면 0 */
  pin: number | null
  /** 열어 둔 힌트. 다시 열 때 같은 근거가 나오는지 확인하고 이 단계로 되돌린다 */
  hint?: { hintId: string; stage: HintStage } | null
}

/** 판과 함께 계속 늘어나는 기록 */
export interface Progress {
  elapsedMs: number
  mistakes: number
  hintsUsed: number
  /** 4단계 적용이나 교정으로 바로 바꾼 횟수. hintsUsed 이하 */
  directReveals: number
  usedNotes: boolean
}

export interface Seals {
  noHint: boolean
  noMistake: boolean
  /** null은 비교할 이전 기록이 3판보다 적다는 뜻 */
  beatMyPace: boolean | null
}

/** 쉬운 기법만으로는 놓을 칸이 없던 구간. 계산은 docs/03 7.1 */
export interface Knot {
  fromMs: number
  toMs: number
  /** 옹이를 푼 결정적 한 수 */
  cell: number
  digit: number
  /** 이 구간에서 도움을 받았다 */
  assisted: boolean
  /** 놓은 순서로 몇 번째 숫자인지(0부터). 나이테에서 옹이의 각도를 정한다 */
  index: number
}

export interface GameResult {
  /** 빈칸 수만큼의 결 굴곡값 */
  ring: number[]
  seals: Seals
  knots: Knot[]
}

export interface GameRecord extends Progress {
  id: string
  /** 진행 중인 판에만 있다. 색인이 유일해서 슬롯마다 한 판만 진행된다. */
  activeSlot?: string
  status: 'active' | 'completed' | 'abandoned'
  /** 저장할 때마다 1씩 증가한다 */
  revision: number
  puzzleId: string
  generatorVersion: string
  seed?: string
  mode: GameMode
  difficulty: Difficulty
  /** 도전. 시작할 때 고정한 현지 날짜. 주간은 그 주 일요일, 월간은 그 달 1일 */
  dailyDate?: string
  track?: Track
  /** 숲길. 정거장 기법과 단계 */
  technique?: TechniqueCode
  trailStep?: TrailStep
  /** 정답과 다른 숫자를 바로 알려 주는 판. 시작할 때 정하고 도중에 바꾸지 않는다 */
  checked?: true
  givens: string
  variant?: VariantPayload
  rating: Rating
  snapshot: Snapshot
  theme: ThemeId
  startedAt: string
  updatedAt: string
  endedAt?: string
  /** 완주한 판에만. P2에서 완주한 판은 저장소가 처음 열 때 기록으로 다시 계산해 채운다 */
  result?: GameResult
}

export type NewGame = GameRecord & { status: 'active'; activeSlot: string; revision: 0 }

export interface Session {
  game: GameRecord
  events: GameEvent[]
}

export interface SessionSummary extends Progress {
  id: string
  puzzleId: string
  mode: GameMode
  difficulty: Difficulty
  dailyDate?: string
  track?: Track
  technique?: TechniqueCode
  trailStep?: TrailStep
  givens: string
  values: string
  updatedAt: string
}

export interface SessionChange {
  sessionId: string
  /** 저장소에 있어야 하는 이전 저장 버전 */
  expectedRevision: number
  revision: number
  snapshot: Snapshot
  progress: Progress
  events: GameEvent[]
  updatedAt: string
}

/** 완주한 판의 요약. 홈의 나무와 기록 목록이 쓴다 */
export interface RingRecord extends Progress {
  id: string
  puzzleId: string
  endedAt: string
  mode: GameMode
  difficulty: Difficulty
  dailyDate?: string
  track?: Track
  technique?: TechniqueCode
  checked?: true
  ring: number[]
  seals: Seals
  knotCount: number
}

/** 같은 모드와 난이도에서 완주한 판의 기록. 최근 것부터 */
export interface RecentResult extends Progress {
  id: string
  endedAt: string
}

export interface Rate {
  hit: number
  total: number
}

export interface StatsGroup {
  mode: GameMode
  difficulty: Difficulty
  started: number
  active: number
  completed: number
  abandoned: number
  bestMs: number | null
  /** 힌트를 쓰지 않은 판의 최단 시간 */
  bestPureMs: number | null
  /** 최근 완료한 최대 10판의 산술평균 */
  recentAvgMs: number | null
  recentCount: number
  noMistake: number
  noHint: number
  /** 최근 완료 10판 중 무힌트 판과 직접 적용을 쓴 판 */
  recentPure: Rate
  recentDirect: Rate
}

export interface StatsSummary {
  /** 시작한 판이 하나라도 있는 모드·난이도만 */
  groups: StatsGroup[]
}

/** 기간과 트랙마다 하나. 다시 풀어도 횟수와 최고 기록만 바뀐다 */
export interface DailyRecord {
  /** 도전 기간의 첫날 */
  date: string
  track: Track
  /** 완주한 판의 수 */
  completions: number
  bestMs: number
  bestPureMs: number | null
  /** 그 기간 안에(완주 당시의 현지 날짜 기준) 완주했거나 마지막 날 시작해 자정을 넘겨 끝냈다 */
  onDay: boolean
  firstEndedAt: string
}

export type AchievementCode =
  | 'FIRST_STEP'
  | 'PURE_MIND_HARD'
  | 'MENTAL_MATH'
  | 'SPEED_BREEZE'
  | 'WING_TAMER'
  | 'MASTER_SUMMIT'
  | 'DAILY_STREAK_7'
  | 'DAILY_MONTH_15'
  | 'TRAIL_HALF'
  | 'TRAIL_END'

export interface AchievementRecord {
  code: AchievementCode
  unlockedAt: string
  /** 해금한 판. 숲길 배우기처럼 판이 아니면 없다 */
  gameId?: string
}

export interface TrailRecord {
  technique: TechniqueCode
  /** 한 수 배우기를 마쳤다 */
  lesson: boolean
  boards: [boolean, boolean]
  /** 관문을 힌트 없이 완주했다 */
  gate: boolean
  updatedAt: string
}

export interface PracticeAttempt {
  id: string
  technique: TechniqueCode
  /** 연습 문제의 번호 */
  drillId: string
  /** 도움 없이 첫 시도에 맞혔다 */
  firstTry: boolean
  assisted: boolean
  completedAt: string
}

export interface PracticeStat {
  technique: TechniqueCode
  total: number
  /** 최근 10회 중 도움 없이 첫 시도에 성공한 횟수 */
  recent: Rate
}

export type PracticeSummary = PracticeStat[]

/** 저장해 둔 문제. key는 예비 문제면 reserve:<난이도>, 맞춤의 예비면 reserve:fit, 도전이면 전체 시드 */
export interface PuzzleRecord {
  key: string
  puzzle: Puzzle
}

/** 기록에 맞춰 미리 골라 둔 문제 */
export interface FitPuzzle {
  puzzle: Puzzle
  /** 이 문제의 무게(분) */
  weight: number
  /** 고를 때 원하던 무게(분) */
  wanted: number
}

export interface PersistedSettings {
  /** 화면과 백업에서 누구의 기록인지 알려 주는 이름. 정하지 않았으면 빈 글자 */
  playerName: string
  theme: ThemeId
  /** 규칙 충돌 표시 */
  showConflicts: boolean
  /** 새로 시작하는 판에서 정답과 다른 숫자를 바로 알린다 */
  checkAnswers: boolean
  highlightSameDigit: boolean
  highlightPeers: boolean
  highlightNotes: boolean
  /** 고른 숫자가 들어갈 수 없는 칸 음영 */
  shadeBlocked: boolean
  autoClearNotes: boolean
  digitSize: DigitSize
  largeNotes: boolean
  showTimer: boolean
  /** 내비게이션, 작은 나이테, 시간을 접는다 */
  focusMode: boolean
  /** 시스템 설정과 별도로 움직임을 줄인다 */
  reduceMotion: boolean
  muted: boolean
  /** 0~1 */
  volume: number
  lastDifficulty: Difficulty
  /** 새 판을 기록에 맞춰 고른다. 켜져 있으면 lastDifficulty는 마지막으로 골라 준 등급이다 */
  pickForMe: boolean
  /** 어두운 화면 권유에 답했다 */
  nightAsked: boolean
}

export interface SudokuBackupBundleV1 {
  app: 'sonamu-sudoku'
  schemaVersion: 1
  exportedAt: string
  games: GameRecord[]
  /** 판 ID마다 순번대로 */
  events: Record<string, GameEvent[]>
  dailies: DailyRecord[]
  achievements: AchievementRecord[]
  trail: TrailRecord[]
  practice: PracticeAttempt[]
  settings: PersistedSettings | null
}
