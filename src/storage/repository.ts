import type { FitGame } from '../engine/fit.ts'
import { sealsOf } from '../engine/gameAnalysis.ts'
import { isChallenge } from '../engine/seed.ts'
import type { Difficulty, Puzzle, TechniqueCode } from '../engine/types.ts'
import { weightOf } from '../engine/weight.ts'
import type { GameEvent } from '../state/gameModel.ts'
import { type Ledger, lessonAfter, trailAfter, unlockedBy } from './achievements.ts'
import { checkBackup, type Contents, makeBackup } from './backup.ts'
import {
  byEnd,
  compareText,
  dailyAfter,
  type GameFields,
  localDateOf,
  practiceSummary,
  summarize,
  toRecent,
} from './stats.ts'
import type {
  AchievementRecord,
  DailyRecord,
  FitPuzzle,
  GameMode,
  GameRecord,
  GameResult,
  NewGame,
  PersistedSettings,
  PracticeAttempt,
  PracticeSummary,
  RecentResult,
  RingRecord,
  Session,
  SessionChange,
  SessionSummary,
  StatsSummary,
  SudokuBackupBundleV1,
  TrailRecord,
} from './types.ts'

/** 다른 창이 먼저 저장했거나 이미 끝난 판이다. 기존 데이터는 그대로 있다. */
export class ConflictError extends Error {
  override name = 'ConflictError'
}

/** 화면은 이 계약만 호출한다. */
export interface ISudokuRepository {
  init(): Promise<void>
  listActiveSessions(): Promise<SessionSummary[]>
  /** 판과 모든 기록. 복기에도 쓴다 */
  loadSession(id: string): Promise<Session | null>
  /** 같은 슬롯에 진행 중인 판이 있으면 replaceId로 그 판을 지정해야 한다. */
  startGame(game: NewGame, replaceId?: string): Promise<void>
  saveTurn(change: SessionChange): Promise<void>
  /** 완주면 결과, 도전 기록, 숲길 진행, 업적을 한 트랜잭션으로 함께 쓴다. */
  finishGame(change: SessionChange, end: 'abandoned' | GameResult): Promise<void>
  /** 완주한 판을 끝난 순서로. from 이상 to 미만의 UTC ISO 시각 */
  getRings(range: { from: string; to: string }): Promise<RingRecord[]>
  /** 이 난이도의 클래식에서 시작한 문제 ID를 최근 것부터 */
  listPlayedPuzzles(difficulty: Difficulty): Promise<string[]>
  /** 완주한 판을 최근 것부터 최대 limit개 */
  getRecentResults(mode: GameMode, difficulty: Difficulty, limit: number): Promise<RecentResult[]>
  /** 예비 문제를 꺼낸다. 꺼낸 문제는 저장소에서 지워진다. */
  takeReservedPuzzle(difficulty: Difficulty): Promise<Puzzle | null>
  /** 꺼내지 않고 본다. 새 판의 예상 옹이 수를 보여 줄 때 쓴다. */
  peekReservedPuzzle(difficulty: Difficulty): Promise<Puzzle | null>
  putReservedPuzzle(puzzle: Puzzle): Promise<void>
  /** 맞춤의 근거가 되는 판. 클래식 규칙으로 풀다 완주했거나 그만둔 것. 순서는 정하지 않는다 */
  getFitGames(): Promise<FitGame[]>
  /** 맞춤의 예비 문제. 난이도와 상관없이 하나이고, 꺼내면 지워진다. */
  takeFitPuzzle(): Promise<FitPuzzle | null>
  peekFitPuzzle(): Promise<FitPuzzle | null>
  putFitPuzzle(fit: FitPuzzle): Promise<void>
  getDailyPuzzle(versionedSeed: string): Promise<Puzzle | null>
  putDailyPuzzle(versionedSeed: string, puzzle: Puzzle): Promise<void>
  getStatsSummary(mode?: GameMode): Promise<StatsSummary>
  /** YYYY-MM */
  getDailyMonthRecords(yearMonth: string): Promise<DailyRecord[]>
  /** 연속 일수를 셀 때 쓰는 전체 기록. 날짜순 */
  listDailyRecords(): Promise<DailyRecord[]>
  getAchievements(): Promise<AchievementRecord[]>
  getTrail(): Promise<TrailRecord[]>
  /** 정거장의 한 수 배우기를 마쳤다고 남긴다. */
  completeLesson(technique: TechniqueCode, at: string): Promise<void>
  recordPractice(attempt: PracticeAttempt): Promise<void>
  getPracticeSummary(): Promise<PracticeSummary>
  loadSettings(): Promise<PersistedSettings | null>
  saveSettings(settings: PersistedSettings): Promise<void>
  exportBackupBundle(now: string): Promise<SudokuBackupBundleV1>
  /** 검사를 모두 통과한 뒤에만 한 트랜잭션으로 교체한다. 실패하면 기존 데이터가 그대로 남는다. */
  importBackupBundle(bundle: unknown): Promise<void>
  /**
   * 모든 기록을 읽어 work가 돌려준 것만 같은 트랜잭션에서 쓴다. 그 사이에 저장한 입력을 잃지 않는다.
   * null이면 아무것도 쓰지 않는다.
   */
  rewrite(work: (present: Contents) => RecordWrites | null): Promise<void>
}

/** 새로 쓰거나 바꿀 기록. 판은 입력 기록까지 통째로 바꾼다 */
export interface RecordWrites extends Ledger {
  sessions: Session[]
  practice: PracticeAttempt[]
}

/** 진행 중인 자리를 비우는 판을 먼저 써야 같은 자리의 다른 판과 부딪히지 않는다. */
export const freeingFirst = (sessions: readonly Session[]): Session[] =>
  [...sessions].sort(
    (a, b) => Number(a.game.status === 'active') - Number(b.game.status === 'active'),
  )

export type WriteEnd = 'active' | 'abandoned' | GameResult

/** 저장할 레코드를 계산한다. 이미 같은 내용이 저장돼 있으면 null, 어긋나면 ConflictError. */
export function nextRecord<T extends GameFields>(
  stored: T | undefined,
  change: SessionChange,
  end: WriteEnd,
): T | null {
  if (!stored) throw new ConflictError('저장된 판이 없습니다')
  const status = typeof end === 'string' ? end : 'completed'
  const next: T = {
    ...stored,
    ...change.progress,
    status,
    revision: change.revision,
    snapshot: change.snapshot,
    updatedAt: change.updatedAt,
  }
  if (status !== 'active') {
    delete next.activeSlot
    next.endedAt = change.updatedAt
  }
  if (typeof end === 'object') next.result = end

  if (stored.revision === change.revision && sameData(stored, next)) return null
  if (stored.status !== 'active' || stored.revision !== change.expectedRevision) {
    throw new ConflictError('다른 창에서 먼저 저장했습니다')
  }
  return next
}

/** 키 순서와 상관없이 같은 값인지 비교한다. */
export function sameData(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false
  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length &&
    keys.every(key => sameData((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]))
  )
}

export const abandon = <T extends GameFields>(stored: T | undefined, endedAt: string): T => {
  if (stored?.status !== 'active') throw new ConflictError('이미 끝난 판입니다')
  const next: T = { ...stored, status: 'abandoned', endedAt, updatedAt: endedAt }
  delete next.activeSlot
  return next
}

/** 완주를 반영해 새로 써야 할 기록만 돌려준다. before는 같은 트랜잭션에서 읽은 전체 기록이다. */
export function completionWrites(
  game: GameRecord,
  events: readonly GameEvent[],
  before: Ledger,
): Ledger {
  const finish = events.find(event => event.type === 'finish')
  const finishedOn = finish?.localDate ?? localDateOf(game.endedAt!)
  const { dailyDate, track, technique } = game

  const isDaily = (r: DailyRecord): boolean => r.date === dailyDate && r.track === track
  const daily =
    isChallenge(game.mode)
      ? dailyAfter(before.dailies.find(isDaily), game, finishedOn)
      : null
  const isStation = (r: TrailRecord): boolean => r.technique === technique
  const station = game.mode === 'trail' ? trailAfter(before.trail.find(isStation), game) : null

  const achievements = unlockedBy(game, {
    dailies: daily ? [...before.dailies.filter(r => !isDaily(r)), daily] : before.dailies,
    trail: station ? [...before.trail.filter(r => !isStation(r)), station] : before.trail,
    achievements: before.achievements,
  })
  return { dailies: daily ? [daily] : [], trail: station ? [station] : [], achievements }
}

/** 버전 1에서 완주했고 아직 다시 계산하지 않은 판에는 도장과 옹이가 없다. */
export function withFullResult<T extends GameFields>(game: T): T {
  const { result } = game
  if (!result || (result.seals && result.knots)) return game
  const { ring, seals = sealsOf(game, []), knots = [] } = result
  return { ...game, result: { ring, seals, knots } }
}

export const toSummary = (game: GameFields): SessionSummary => ({
  id: game.id,
  puzzleId: game.puzzleId,
  mode: game.mode,
  difficulty: game.difficulty,
  dailyDate: game.dailyDate,
  track: game.track,
  technique: game.technique,
  trailStep: game.trailStep,
  givens: game.givens,
  values: game.snapshot.values,
  elapsedMs: game.elapsedMs,
  mistakes: game.mistakes,
  hintsUsed: game.hintsUsed,
  directReveals: game.directReveals,
  usedNotes: game.usedNotes,
  updatedAt: game.updatedAt,
})

export function toRing(game: GameFields): RingRecord {
  const { ring, seals, knots } = withFullResult(game).result!
  return {
    ...toRecent(game),
    puzzleId: game.puzzleId,
    mode: game.mode,
    difficulty: game.difficulty,
    dailyDate: game.dailyDate,
    track: game.track,
    technique: game.technique,
    ...(game.checked ? { checked: true as const } : {}),
    ring,
    seals,
    knotCount: knots.length,
  }
}

export const reserveKey = (difficulty: Difficulty): string => `reserve:${difficulty}`
export const FIT_KEY = 'reserve:fit'

/** 숲길과 가져온 문제는 스스로 고른 난이도가 아니고, 대각선과 킬러는 무게를 잴 근거가 없다. */
export const countsForFit = ({ mode, status }: GameFields): boolean =>
  (mode === 'classic' || isChallenge(mode)) && status !== 'active'

export const toFitGame = (game: GameRecord): FitGame => ({
  id: game.id,
  puzzleId: game.puzzleId,
  difficulty: game.difficulty,
  completed: game.status === 'completed',
  endedAt: game.endedAt!,
  elapsedMs: game.elapsedMs,
  hintsUsed: game.hintsUsed,
  mistakes: game.mistakes,
  ...(game.checked ? { checked: true as const } : {}),
  weight: weightOf(game.rating.path),
})

export const byDay = (a: DailyRecord, b: DailyRecord): number =>
  compareText(a.date, b.date) || compareText(a.track, b.track)
export const byUnlock = (a: AchievementRecord, b: AchievementRecord): number =>
  compareText(a.unlockedAt, b.unlockedAt) || compareText(a.code, b.code)

/** 단위 테스트용 구현. 값을 복사해서 보관하므로 밖에서 바꿔도 저장 내용은 그대로다. */
export class MemoryRepository implements ISudokuRepository {
  private games = new Map<string, GameRecord>()
  private events = new Map<string, GameEvent[]>()
  private puzzles = new Map<string, Puzzle>()
  private fit: FitPuzzle | null = null
  private dailies = new Map<string, DailyRecord>()
  private trail = new Map<string, TrailRecord>()
  private achievements = new Map<string, AchievementRecord>()
  private practice = new Map<string, PracticeAttempt>()
  private settings: PersistedSettings | null = null

  async init(): Promise<void> {}

  async listActiveSessions(): Promise<SessionSummary[]> {
    return this.all().filter(game => game.status === 'active').map(toSummary)
  }

  async loadSession(id: string): Promise<Session | null> {
    const game = this.games.get(id)
    return game ? structuredClone({ game, events: this.events.get(id)! }) : null
  }

  async startGame(game: NewGame, replaceId?: string): Promise<void> {
    if (this.games.has(game.id)) throw new ConflictError('이미 시작한 판입니다')
    const replaced = replaceId ? abandon(this.games.get(replaceId), game.startedAt) : null
    const busy = this.all().some(g => g.activeSlot === game.activeSlot && g.id !== replaceId)
    if (busy) throw new ConflictError('진행 중인 판이 있습니다')
    if (replaced) this.games.set(replaced.id, replaced)
    this.games.set(game.id, structuredClone(game))
    this.events.set(game.id, [])
  }

  saveTurn(change: SessionChange): Promise<void> {
    return this.write(change, 'active')
  }

  finishGame(change: SessionChange, end: 'abandoned' | GameResult): Promise<void> {
    return this.write(change, end)
  }

  async getRings({ from, to }: { from: string; to: string }): Promise<RingRecord[]> {
    return this.completed().filter(g => g.endedAt! >= from && g.endedAt! < to).map(toRing)
  }

  async listPlayedPuzzles(difficulty: Difficulty): Promise<string[]> {
    const games = this.all()
      .filter(game => game.mode === 'classic' && game.difficulty === difficulty)
      .sort((a, b) => compareText(b.startedAt, a.startedAt))
    return [...new Set(games.map(game => game.puzzleId))]
  }

  async getRecentResults(
    mode: GameMode,
    difficulty: Difficulty,
    limit: number,
  ): Promise<RecentResult[]> {
    return this.completed()
      .filter(game => game.mode === mode && game.difficulty === difficulty)
      .reverse()
      .slice(0, limit)
      .map(toRecent)
  }

  async takeReservedPuzzle(difficulty: Difficulty): Promise<Puzzle | null> {
    const puzzle = await this.peekReservedPuzzle(difficulty)
    this.puzzles.delete(reserveKey(difficulty))
    return puzzle
  }

  async peekReservedPuzzle(difficulty: Difficulty): Promise<Puzzle | null> {
    return structuredClone(this.puzzles.get(reserveKey(difficulty)) ?? null)
  }

  async putReservedPuzzle(puzzle: Puzzle): Promise<void> {
    this.puzzles.set(reserveKey(puzzle.difficulty), structuredClone(puzzle))
  }

  async getFitGames(): Promise<FitGame[]> {
    return this.all().filter(countsForFit).map(toFitGame)
  }

  async takeFitPuzzle(): Promise<FitPuzzle | null> {
    const { fit } = this
    this.fit = null
    return fit
  }

  async peekFitPuzzle(): Promise<FitPuzzle | null> {
    return structuredClone(this.fit)
  }

  async putFitPuzzle(fit: FitPuzzle): Promise<void> {
    this.fit = structuredClone(fit)
  }

  async getDailyPuzzle(versionedSeed: string): Promise<Puzzle | null> {
    return structuredClone(this.puzzles.get(versionedSeed) ?? null)
  }

  async putDailyPuzzle(versionedSeed: string, puzzle: Puzzle): Promise<void> {
    this.puzzles.set(versionedSeed, structuredClone(puzzle))
  }

  async getStatsSummary(mode?: GameMode): Promise<StatsSummary> {
    return summarize(this.all().filter(game => !mode || game.mode === mode))
  }

  async getDailyMonthRecords(yearMonth: string): Promise<DailyRecord[]> {
    return (await this.listDailyRecords()).filter(r => r.date.startsWith(`${yearMonth}-`))
  }

  async listDailyRecords(): Promise<DailyRecord[]> {
    return structuredClone([...this.dailies.values()]).sort(byDay)
  }

  async getAchievements(): Promise<AchievementRecord[]> {
    return structuredClone([...this.achievements.values()]).sort(byUnlock)
  }

  async getTrail(): Promise<TrailRecord[]> {
    return structuredClone([...this.trail.values()]).sort((a, b) =>
      compareText(a.technique, b.technique),
    )
  }

  async completeLesson(technique: TechniqueCode, at: string): Promise<void> {
    const next = lessonAfter(this.trail.get(technique), technique, at)
    if (next) this.trail.set(technique, next)
  }

  async recordPractice(attempt: PracticeAttempt): Promise<void> {
    this.practice.set(attempt.id, structuredClone(attempt))
  }

  async getPracticeSummary(): Promise<PracticeSummary> {
    return practiceSummary([...this.practice.values()])
  }

  async loadSettings(): Promise<PersistedSettings | null> {
    return structuredClone(this.settings)
  }

  async saveSettings(settings: PersistedSettings): Promise<void> {
    this.settings = structuredClone(settings)
  }

  async exportBackupBundle(now: string): Promise<SudokuBackupBundleV1> {
    return makeBackup(this.contents(), now)
  }

  async rewrite(work: (present: Contents) => RecordWrites | null): Promise<void> {
    const writes = structuredClone(work(this.contents()))
    if (!writes) return
    for (const { game, events } of writes.sessions) {
      this.games.set(game.id, game)
      this.events.set(game.id, events)
    }
    for (const r of writes.dailies) this.dailies.set(`${r.date} ${r.track}`, r)
    for (const r of writes.trail) this.trail.set(r.technique, r)
    for (const r of writes.achievements) this.achievements.set(r.code, r)
    for (const r of writes.practice) this.practice.set(r.id, r)
  }

  async importBackupBundle(bundle: unknown): Promise<void> {
    const backup = checkBackup(bundle)
    this.games = new Map(backup.games.map(game => [game.id, game]))
    this.events = new Map(Object.entries(backup.events))
    this.dailies = new Map(backup.dailies.map(r => [`${r.date} ${r.track}`, r]))
    this.achievements = new Map(backup.achievements.map(r => [r.code, r]))
    this.trail = new Map(backup.trail.map(r => [r.technique, r]))
    this.practice = new Map(backup.practice.map(r => [r.id, r]))
    this.settings = backup.settings
  }

  private contents(): Contents {
    return structuredClone({
      games: [...this.games.values()],
      events: Object.fromEntries(this.events),
      dailies: [...this.dailies.values()],
      achievements: [...this.achievements.values()],
      trail: [...this.trail.values()],
      practice: [...this.practice.values()],
      settings: this.settings,
    })
  }

  private all(): GameRecord[] {
    return structuredClone([...this.games.values()])
  }

  private completed(): GameRecord[] {
    return this.all().filter(game => game.status === 'completed').sort(byEnd)
  }

  private async write(change: SessionChange, end: WriteEnd): Promise<void> {
    const next = nextRecord(this.games.get(change.sessionId), change, end)
    if (!next) return
    const ledger: Ledger | null =
      next.status === 'completed'
        ? completionWrites(next, change.events, {
            dailies: [...this.dailies.values()],
            trail: [...this.trail.values()],
            achievements: [...this.achievements.values()],
          })
        : null
    // 복사에 실패하면 아무것도 바뀌지 않도록 모두 복사한 다음에 넣는다.
    const [game, events] = structuredClone([next, change.events] as const)
    this.games.set(game.id, game)
    this.events.get(game.id)!.push(...events)
    for (const r of ledger?.dailies ?? []) this.dailies.set(`${r.date} ${r.track}`, r)
    for (const r of ledger?.trail ?? []) this.trail.set(r.technique, r)
    for (const r of ledger?.achievements ?? []) this.achievements.set(r.code, r)
  }
}
