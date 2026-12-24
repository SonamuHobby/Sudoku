import { parseGrid } from '../engine/board.ts'
import { solveExact } from '../engine/exactSolver.ts'
import type { FitGame } from '../engine/fit.ts'
import { analyzeGame, sealsOf } from '../engine/gameAnalysis.ts'
import { rulesFor } from '../engine/topology.ts'
import type { Difficulty, Puzzle, Rating, SolveStep, TechniqueCode } from '../engine/types.ts'
import { t } from '../i18n/index.ts'
import type { GameEvent } from '../state/gameModel.ts'
import { lessonAfter, unlockedBy } from './achievements.ts'
import { checkBackup, type Contents, makeBackup } from './backup.ts'
import {
  abandon,
  byDay,
  byUnlock,
  completionWrites,
  ConflictError,
  countsForFit,
  FIT_KEY,
  freeingFirst,
  type ISudokuRepository,
  nextRecord,
  type RecordWrites,
  reserveKey,
  toFitGame,
  toRing,
  toSummary,
  withFullResult,
  type WriteEnd,
} from './repository.ts'
import { byEnd, type GameFields, practiceSummary, summarize, toRecent } from './stats.ts'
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
  PuzzleRecord,
  RecentResult,
  RingRecord,
  Session,
  SessionChange,
  SessionSummary,
  StatsSummary,
  SudokuBackupBundleV1,
  TrailRecord,
} from './types.ts'

export const DB_NAME = 'sonamu_sudoku_v1'
const DB_VERSION = 2
/** settings 저장소의 표시. 버전 1에서 완주한 판을 아직 채우지 않았다 */
const BACKFILL = 'backfill'
/** 백업에 들어가는 저장소. 예비 문제와 오늘의 도전 문제(puzzles)는 넣지 않는다 */
const BACKED_UP = ['games', 'events', 'dailies', 'achievements', 'trail', 'practice', 'settings']

type StoredEvent = GameEvent & { gameId: string }
type FitRecord = PuzzleRecord & FitPuzzle

/**
 * 풀이 경로는 JSON 글로 묶어 둔다. 배열로 두면 완주한 판 1,000개를 읽는 데 190ms, 글로 두면 120ms가 든다.
 * 버전 1에서 시작한 판은 배열로 남아 있다.
 */
type StoredGame = GameFields & { rating: Omit<Rating, 'path'> & { path: string | SolveStep[] } }

const pack = (game: GameRecord): StoredGame => ({
  ...game,
  rating: { ...game.rating, path: JSON.stringify(game.rating.path) },
})

function unpack(game: StoredGame): GameRecord {
  const { path } = game.rating
  const steps = typeof path === 'string' ? (JSON.parse(path) as SolveStep[]) : path
  return { ...game, rating: { ...game.rating, path: steps } }
}

const done = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

const all = <T>(tx: IDBTransaction, store: string): Promise<T[]> =>
  done<T[]>(tx.objectStore(store).getAll())

const eventsOf = (gameId: string): IDBKeyRange =>
  IDBKeyRange.bound([gameId, 0], [gameId, Number.MAX_SAFE_INTEGER])
/** 여러 값으로 된 색인에서 앞부분이 같은 것 전부. 배열은 문자열보다 뒤에 정렬된다 */
const startingWith = (...prefix: string[]): IDBKeyRange =>
  IDBKeyRange.bound(prefix, [...prefix, []])

/** 백업에 들어가는 모든 기록 */
async function readAll(tx: IDBTransaction): Promise<Contents> {
  const [games, stored, dailies, achievements, trail, practice, settings] = await Promise.all([
    all<StoredGame>(tx, 'games'),
    all<StoredEvent>(tx, 'events'),
    all<DailyRecord>(tx, 'dailies'),
    all<AchievementRecord>(tx, 'achievements'),
    all<TrailRecord>(tx, 'trail'),
    all<PracticeAttempt>(tx, 'practice'),
    done<PersistedSettings | undefined>(tx.objectStore('settings').get('default')),
  ])
  const events = Object.fromEntries(games.map(({ id }) => [id, [] as GameEvent[]]))
  for (const event of stored) events[event.gameId]!.push(withoutGameId(event))
  return {
    games: games.map(game => unpack(withFullResult(game))),
    events,
    dailies,
    achievements,
    trail,
    practice,
    settings: settings ?? null,
  }
}

const withoutKey = ({ key: _, ...fit }: FitRecord): FitPuzzle => fit
const withoutGameId = ({ gameId: _, ...event }: StoredEvent): GameEvent => event as GameEvent

function analyze(game: GameRecord, events: readonly GameEvent[]) {
  const givens = parseGrid(game.givens)!
  const rules = rulesFor(game.variant)
  const exact = solveExact(givens, undefined, rules)
  if (exact.status !== 'unique') throw new Error(`답이 하나가 아닌 판: ${game.id}`)
  return analyzeGame({ givens, solution: exact.solution, events, rules })
}

export class IndexedDbRepository implements ISudokuRepository {
  /** 여는 중이거나 열린 연결. 동시에 요청해도 하나만 연다 */
  private connection: Promise<IDBDatabase> | null = null
  /** 백업에 들어가는 기록을 이 연결에서 바꿀 때마다 부른다 */
  onChange: (() => void) | null = null

  constructor(private readonly name = DB_NAME) {}

  async init(): Promise<void> {
    await this.connect()
    // 채운 내용을 쓰지 못해도 앱은 연다. 표시가 남아 있어 다음에 열 때 다시 시도한다.
    await this.backfill().catch(() => {})
  }

  private connect(): Promise<IDBDatabase> {
    if (this.connection) return this.connection
    const opening = this.open()
    this.connection = opening
    // 연결이 닫히거나 여는 데 실패하면 잊어버리고, 다음 요청에서 다시 연다.
    const forget = (): void => {
      if (this.connection === opening) this.connection = null
    }
    opening.then(db => {
      // 다른 창이 새 버전으로 올리거나 지울 때 막지 않는다.
      db.onversionchange = () => {
        db.close()
        forget()
      }
      db.onclose = forget
    }, forget)
    return opening
  }

  private open(): Promise<IDBDatabase> {
    const request = indexedDB.open(this.name, DB_VERSION)
    request.onupgradeneeded = event => {
      // 구조를 바꿀 때는 DB_VERSION을 올리고 여기에 이전 단계를 순서대로 더한다.
      const db = request.result
      const tx = request.transaction!
      if (event.oldVersion < 1) {
        const games = db.createObjectStore('games', { keyPath: 'id' })
        games.createIndex('activeSlot', 'activeSlot', { unique: true })
        games.createIndex('endedAt', 'endedAt')
        games.createIndex('byResult', ['mode', 'difficulty', 'status', 'endedAt'])
        db.createObjectStore('events', { keyPath: ['gameId', 'seq'] })
        db.createObjectStore('settings')
      }
      if (event.oldVersion < 2) {
        const games = tx.objectStore('games')
        games.createIndex('played', ['mode', 'difficulty', 'startedAt', 'puzzleId'])
        db.createObjectStore('puzzles', { keyPath: 'key' })
        db.createObjectStore('dailies', { keyPath: ['date', 'track'] }).createIndex('date', 'date')
        db.createObjectStore('achievements', { keyPath: 'code' })
        db.createObjectStore('trail', { keyPath: 'technique' })
        const practice = db.createObjectStore('practice', { keyPath: 'id' })
        practice.createIndex('byTechnique', ['technique', 'completedAt'])
        if (event.oldVersion === 1) tx.objectStore('settings').put(true, BACKFILL)
      }
    }
    return done(request)
  }

  /** 버전 1에서 완주한 판의 도장과 옹이를 기록에서 다시 계산하고, 그 판들로 업적을 해금한다. */
  private async backfill(): Promise<void> {
    const waiting = await this.run(['settings'], 'readonly', tx =>
      done(tx.objectStore('settings').get(BACKFILL)),
    )
    if (!waiting) return
    await this.run(['games', 'events', 'achievements', 'settings'], 'readwrite', async tx => {
      const games = tx.objectStore('games')
      const completed = (await all<StoredGame>(tx, 'games'))
        .map(unpack)
        .filter(game => game.status === 'completed')
        .sort(byEnd)
      const achievements = await all<AchievementRecord>(tx, 'achievements')
      for (const [i, game] of completed.entries()) {
        // 버전 1에는 클래식만 있어 오늘의 도전과 숲길 기록은 보지 않아도 된다.
        for (const record of unlockedBy(game, { dailies: [], trail: [], achievements })) {
          achievements.push(record)
          tx.objectStore('achievements').put(record)
        }
        const result = game.result!
        if (result.seals && result.knots) continue
        const recentMs = completed
          .slice(0, i)
          .filter(g => g.mode === game.mode && g.difficulty === game.difficulty)
          .slice(-5)
          .map(g => g.elapsedMs)
        const seals = sealsOf(game, recentMs)
        const events = await done<StoredEvent[]>(
          tx.objectStore('events').getAll(eventsOf(game.id)),
        )
        let analysis: Pick<GameResult, 'ring' | 'knots'>
        try {
          analysis = analyze(game, events.map(withoutGameId))
        } catch {
          // 다시 풀어 볼 수 없는 기록이다. 저장된 결은 그대로 쓴다.
          analysis = { ring: result.ring, knots: [] }
        }
        games.put(pack({ ...game, result: { ...analysis, seals } }))
      }
      tx.objectStore('settings').delete(BACKFILL)
    })
  }

  listActiveSessions(): Promise<SessionSummary[]> {
    return this.run(['games'], 'readonly', async tx => {
      const games = await done<StoredGame[]>(tx.objectStore('games').index('activeSlot').getAll())
      return games.map(toSummary)
    })
  }

  loadSession(id: string): Promise<Session | null> {
    return this.run(['games', 'events'], 'readonly', async tx => {
      const game = await done<StoredGame | undefined>(tx.objectStore('games').get(id))
      if (!game) return null
      const stored = await done<StoredEvent[]>(tx.objectStore('events').getAll(eventsOf(id)))
      return { game: unpack(withFullResult(game)), events: stored.map(withoutGameId) }
    })
  }

  startGame(game: NewGame, replaceId?: string): Promise<void> {
    return this.run(['games'], 'readwrite', async tx => {
      const games = tx.objectStore('games')
      if (replaceId) {
        const stored = await done<StoredGame | undefined>(games.get(replaceId))
        await done(games.put(abandon(stored, game.startedAt)))
      }
      try {
        await done(games.add(pack(game)))
      } catch (error) {
        if ((error as DOMException).name === 'ConstraintError') {
          throw new ConflictError('진행 중인 판이 있습니다')
        }
        throw error
      }
    })
  }

  saveTurn(change: SessionChange): Promise<void> {
    return this.write(change, 'active')
  }

  finishGame(change: SessionChange, end: 'abandoned' | GameResult): Promise<void> {
    return this.write(change, end)
  }

  getRings({ from, to }: { from: string; to: string }): Promise<RingRecord[]> {
    return this.run(['games'], 'readonly', async tx => {
      const range = IDBKeyRange.bound(from, to, false, true)
      const games = await done<StoredGame[]>(tx.objectStore('games').index('endedAt').getAll(range))
      return games.filter(game => game.status === 'completed').map(toRing)
    })
  }

  /** 홈이 난이도마다 부르므로 판을 읽지 않고 색인만 훑는다. */
  listPlayedPuzzles(difficulty: Difficulty): Promise<string[]> {
    return this.run(['games'], 'readonly', tx => {
      const range = startingWith('classic', difficulty)
      const request = tx.objectStore('games').index('played').openKeyCursor(range, 'prev')
      const ids = new Set<string>()
      return new Promise((resolve, reject) => {
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          const cursor = request.result
          if (!cursor) return resolve([...ids])
          ids.add((cursor.key as string[])[3]!)
          cursor.continue()
        }
      })
    })
  }

  getRecentResults(
    mode: GameMode,
    difficulty: Difficulty,
    limit: number,
  ): Promise<RecentResult[]> {
    return this.run(['games'], 'readonly', async tx => {
      const games = tx.objectStore('games')
      const range = startingWith(mode, difficulty, 'completed')
      const ids = (await done(games.index('byResult').getAllKeys(range))).reverse().slice(0, limit)
      const recent = await Promise.all(ids.map(id => done<StoredGame>(games.get(id))))
      return recent.map(toRecent)
    })
  }

  takeReservedPuzzle(difficulty: Difficulty): Promise<Puzzle | null> {
    return this.run(['puzzles'], 'readwrite', async tx => {
      const puzzles = tx.objectStore('puzzles')
      const stored = await done<PuzzleRecord | undefined>(puzzles.get(reserveKey(difficulty)))
      puzzles.delete(reserveKey(difficulty))
      return stored?.puzzle ?? null
    })
  }

  peekReservedPuzzle(difficulty: Difficulty): Promise<Puzzle | null> {
    return this.getPuzzle(reserveKey(difficulty))
  }

  putReservedPuzzle(puzzle: Puzzle): Promise<void> {
    return this.put('puzzles', { key: reserveKey(puzzle.difficulty), puzzle })
  }

  getFitGames(): Promise<FitGame[]> {
    return this.run(['games'], 'readonly', async tx => {
      // 진행 중인 판에는 endedAt이 없어 이 색인에 들어가지 않는다.
      const games = await done<StoredGame[]>(tx.objectStore('games').index('endedAt').getAll())
      return games.filter(countsForFit).map(game => toFitGame(unpack(game)))
    })
  }

  takeFitPuzzle(): Promise<FitPuzzle | null> {
    return this.run(['puzzles'], 'readwrite', async tx => {
      const puzzles = tx.objectStore('puzzles')
      const stored = await done<FitRecord | undefined>(puzzles.get(FIT_KEY))
      puzzles.delete(FIT_KEY)
      return stored ? withoutKey(stored) : null
    })
  }

  peekFitPuzzle(): Promise<FitPuzzle | null> {
    return this.run(['puzzles'], 'readonly', async tx => {
      const stored = await done<FitRecord | undefined>(tx.objectStore('puzzles').get(FIT_KEY))
      return stored ? withoutKey(stored) : null
    })
  }

  putFitPuzzle(fit: FitPuzzle): Promise<void> {
    return this.put('puzzles', { key: FIT_KEY, ...fit } satisfies FitRecord)
  }

  getDailyPuzzle(versionedSeed: string): Promise<Puzzle | null> {
    return this.getPuzzle(versionedSeed)
  }

  putDailyPuzzle(versionedSeed: string, puzzle: Puzzle): Promise<void> {
    return this.put('puzzles', { key: versionedSeed, puzzle })
  }

  getStatsSummary(mode?: GameMode): Promise<StatsSummary> {
    return this.run(['games'], 'readonly', async tx => {
      const games = tx.objectStore('games')
      const found = mode ? games.index('played').getAll(startingWith(mode)) : games.getAll()
      return summarize(await done<StoredGame[]>(found))
    })
  }

  getDailyMonthRecords(yearMonth: string): Promise<DailyRecord[]> {
    return this.run(['dailies'], 'readonly', async tx => {
      const range = IDBKeyRange.bound(`${yearMonth}-01`, `${yearMonth}-31`)
      const records = tx.objectStore('dailies').index('date').getAll(range)
      return (await done<DailyRecord[]>(records)).sort(byDay)
    })
  }

  listDailyRecords(): Promise<DailyRecord[]> {
    return this.run(['dailies'], 'readonly', async tx =>
      (await all<DailyRecord>(tx, 'dailies')).sort(byDay),
    )
  }

  getAchievements(): Promise<AchievementRecord[]> {
    return this.run(['achievements'], 'readonly', async tx =>
      (await all<AchievementRecord>(tx, 'achievements')).sort(byUnlock),
    )
  }

  getTrail(): Promise<TrailRecord[]> {
    return this.run(['trail'], 'readonly', tx => all<TrailRecord>(tx, 'trail'))
  }

  completeLesson(technique: TechniqueCode, at: string): Promise<void> {
    return this.run(['trail'], 'readwrite', async tx => {
      const trail = tx.objectStore('trail')
      const before = await done<TrailRecord | undefined>(trail.get(technique))
      const next = lessonAfter(before, technique, at)
      if (next) trail.put(next)
    })
  }

  recordPractice(attempt: PracticeAttempt): Promise<void> {
    return this.put('practice', attempt)
  }

  getPracticeSummary(): Promise<PracticeSummary> {
    return this.run(['practice'], 'readonly', async tx =>
      practiceSummary(await all<PracticeAttempt>(tx, 'practice')),
    )
  }

  loadSettings(): Promise<PersistedSettings | null> {
    return this.run(
      ['settings'],
      'readonly',
      async tx => (await done(tx.objectStore('settings').get('default'))) ?? null,
    )
  }

  saveSettings(settings: PersistedSettings): Promise<void> {
    return this.run(['settings'], 'readwrite', async tx => {
      await done(tx.objectStore('settings').put(settings, 'default'))
    })
  }

  exportBackupBundle(now: string): Promise<SudokuBackupBundleV1> {
    return this.run(BACKED_UP, 'readonly', async tx => makeBackup(await readAll(tx), now))
  }

  rewrite(work: (present: Contents) => RecordWrites | null): Promise<void> {
    return this.run(BACKED_UP, 'readwrite', async tx => {
      const writes = work(await readAll(tx))
      if (!writes) return
      const { sessions, dailies, achievements, trail, practice } = writes
      const stored = tx.objectStore('events')
      for (const { game, events } of freeingFirst(sessions)) {
        tx.objectStore('games').put(pack(game))
        stored.delete(eventsOf(game.id))
        for (const event of events) stored.add({ ...event, gameId: game.id })
      }
      for (const [store, records] of Object.entries({ dailies, achievements, trail, practice })) {
        for (const record of records) tx.objectStore(store).put(record)
      }
    })
  }

  async importBackupBundle(bundle: unknown): Promise<void> {
    const backup = checkBackup(bundle)
    await this.run(BACKED_UP, 'readwrite', async tx => {
      for (const store of BACKED_UP) tx.objectStore(store).clear()
      const lists = {
        games: backup.games.map(pack),
        events: Object.entries(backup.events).flatMap(([gameId, events]) =>
          events.map(event => ({ ...event, gameId })),
        ),
        dailies: backup.dailies,
        achievements: backup.achievements,
        trail: backup.trail,
        practice: backup.practice,
      }
      for (const [store, records] of Object.entries(lists)) {
        for (const record of records) tx.objectStore(store).add(record)
      }
      if (backup.settings) tx.objectStore('settings').put(backup.settings, 'default')
    })
  }

  private write(change: SessionChange, end: WriteEnd): Promise<void> {
    const completing = typeof end === 'object'
    const stores = ['games', 'events', ...(completing ? ['dailies', 'trail', 'achievements'] : [])]
    return this.run(stores, 'readwrite', async tx => {
      const games = tx.objectStore('games')
      const stored = await done<StoredGame | undefined>(games.get(change.sessionId))
      const next = nextRecord(stored, change, end)
      if (!next) return
      games.put(next)
      const events = tx.objectStore('events')
      // add는 같은 순번이 이미 있으면 실패하므로 기록이 덮어써지지 않는다.
      for (const event of change.events) events.add({ ...event, gameId: next.id })
      if (!completing) return
      const [dailies, trail, achievements] = await Promise.all([
        all<DailyRecord>(tx, 'dailies'),
        all<TrailRecord>(tx, 'trail'),
        all<AchievementRecord>(tx, 'achievements'),
      ])
      const writes = completionWrites(unpack(next), change.events, {
        dailies,
        trail,
        achievements,
      })
      for (const record of writes.dailies) tx.objectStore('dailies').put(record)
      for (const record of writes.trail) tx.objectStore('trail').put(record)
      for (const record of writes.achievements) tx.objectStore('achievements').put(record)
    })
  }

  private getPuzzle(key: string): Promise<Puzzle | null> {
    return this.run(['puzzles'], 'readonly', async tx => {
      const stored = await done<PuzzleRecord | undefined>(tx.objectStore('puzzles').get(key))
      return stored?.puzzle ?? null
    })
  }

  private put(store: string, record: unknown): Promise<void> {
    return this.run([store], 'readwrite', async tx => {
      await done(tx.objectStore(store).put(record))
    })
  }

  /** 요청의 성공이 아니라 트랜잭션 완료를 기다린다. 작업이 실패하면 전부 되돌린다. */
  private async run<T>(
    stores: string[],
    mode: IDBTransactionMode,
    work: (tx: IDBTransaction) => Promise<T>,
  ): Promise<T> {
    const tx = (await this.connect()).transaction(stores, mode)
    const settled = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error ?? new DOMException(t('account.detail.canceled'), 'AbortError'))
    })
    settled.catch(() => {})
    let result: T
    try {
      result = await work(tx)
    } catch (error) {
      try {
        tx.abort()
      } catch {
        // 실패한 요청 때문에 이미 취소된 경우
      }
      await settled.catch(() => {})
      throw error
    }
    await settled
    if (mode === 'readwrite' && stores.some(store => BACKED_UP.includes(store))) this.onChange?.()
    return result
  }
}
