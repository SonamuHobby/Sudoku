import { PUZZLES } from '../../src/data/puzzles.ts'
import { formatGrid, parseGrid } from '../../src/engine/board.ts'
import { solveExact } from '../../src/engine/exactSolver.ts'
import { isChallenge } from '../../src/engine/seed.ts'
import { rulesFor } from '../../src/engine/topology.ts'
import type { Difficulty, Puzzle, TechniqueCode } from '../../src/engine/types.ts'
import {
  type GameEvent,
  planNotes,
  planPlace,
  planSweep,
  replayEvents,
} from '../../src/state/gameModel.ts'
import { makeBackup } from '../../src/storage/backup.ts'
import type { ISudokuRepository } from '../../src/storage/repository.ts'
import { localDateOf } from '../../src/storage/stats.ts'
import type {
  FitPuzzle,
  GameResult,
  NewGame,
  PersistedSettings,
  PracticeAttempt,
  Progress,
  SessionChange,
  SudokuBackupBundleV1,
  Track,
  TrailStep,
} from '../../src/storage/types.ts'

/** 같은 시나리오를 단위 테스트(메모리)와 실제 브라우저(IndexedDB)에서 실행한다. 테스트 도구에 의존하지 않는다. */
export interface Harness {
  /** 비어 있는 저장소 */
  create(): Promise<ISudokuRepository>
  /** create로 만든 저장소와 같은 데이터를 보는 또 다른 연결 */
  reopen(): Promise<ISudokuRepository>
}

export interface Scenario {
  name: string
  run(harness: Harness): Promise<void>
}

/** 키 순서와 상관없이 같은 내용이면 같은 글이 된다. 값이 undefined인 항목은 없는 것으로 본다 */
const show = (value: unknown): string =>
  JSON.stringify(value, (_, inner: unknown) =>
    inner && typeof inner === 'object' && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => (a < b ? -1 : 1)))
      : inner,
  ) ?? String(value)

export function same(actual: unknown, expected: unknown, what: string): void {
  if (show(actual) !== show(expected)) {
    throw new Error(`${what}: 기대 ${show(expected)}, 실제 ${show(actual)}`)
  }
}

export async function rejects(work: Promise<unknown>, what: string, name?: string): Promise<void> {
  const error = await work.then(
    () => null,
    (e: Error) => e,
  )
  if (!error) throw new Error(`${what}: 거절되어야 하는데 성공했습니다`)
  if (name && error.name !== name) throw new Error(`${what}: ${name}이 아니라 ${error.name}`)
}

const GIVENS = `12${'0'.repeat(79)}`
const time = (minute: number): string => new Date(Date.UTC(2026, 11, 23, 0, minute)).toISOString()

export function newGame(id: string, more: Partial<NewGame> = {}): NewGame {
  return {
    id,
    activeSlot: 'classic',
    status: 'active',
    revision: 0,
    puzzleId: `p-${id}`,
    generatorVersion: 'test',
    mode: 'classic',
    difficulty: 'easy',
    givens: GIVENS,
    rating: { version: 'v1', maxTier: 1, knots: 0, path: [] },
    snapshot: {
      version: 1,
      values: GIVENS,
      notes: Array<number>(81).fill(0),
      boardRevision: 0,
      memo: false,
      pin: null,
    },
    theme: 'pine',
    startedAt: time(0),
    updatedAt: time(0),
    elapsedMs: 0,
    mistakes: 0,
    hintsUsed: 0,
    directReveals: 0,
    usedNotes: false,
    ...more,
  }
}

/** from번째 저장 다음의 변경. 숫자 하나를 놓은 기록 하나를 담는다. */
export function turn(id: string, from: number, more: Partial<SessionChange> = {}): SessionChange {
  const cell = 10 + from
  const values = GIVENS.slice(0, cell) + '3' + GIVENS.slice(cell + 1)
  const event: GameEvent = {
    seq: from + 1,
    at: (from + 1) * 1000,
    type: 'change',
    kind: 'place',
    changes: [{ cell, prevValue: 0, nextValue: 3, prevNotes: 0, nextNotes: 0 }],
  }
  return {
    sessionId: id,
    expectedRevision: from,
    revision: from + 1,
    snapshot: { ...newGame(id).snapshot, values, boardRevision: from + 1 },
    progress: {
      elapsedMs: (from + 1) * 1000,
      mistakes: 0,
      hintsUsed: 0,
      directReveals: 0,
      usedNotes: false,
    },
    events: [event],
    updatedAt: time(from + 1),
    ...more,
  }
}

export const RESULT: GameResult = {
  ring: [0.5, -0.5],
  seals: { noHint: true, noMistake: true, beatMyPace: null },
  knots: [{ fromMs: 0, toMs: 9000, cell: 3, digit: 4, assisted: false, index: 0 }],
}

export const SETTINGS: PersistedSettings = {
  playerName: '솔이',
  theme: 'night',
  showConflicts: true,
  checkAnswers: false,
  highlightSameDigit: true,
  highlightPeers: false,
  highlightNotes: true,
  shadeBlocked: false,
  autoClearNotes: true,
  digitSize: 'normal',
  largeNotes: false,
  showTimer: true,
  focusMode: false,
  reduceMotion: false,
  muted: false,
  volume: 0.7,
  lastDifficulty: 'hard',
  pickForMe: true,
  nightAsked: false,
}

const PUZZLE = PUZZLES[0]!

/** 실제로 풀 수 있는 문제로 시작하는 판. 슬롯은 모드에서 정한다. */
export function realGame(id: string, more: Partial<NewGame> = {}): NewGame {
  const givens = more.givens ?? PUZZLE.givens
  const { mode = 'classic', dailyDate, track } = more
  return newGame(id, {
    puzzleId: PUZZLE.id,
    givens,
    snapshot: { ...newGame(id).snapshot, values: givens },
    activeSlot: isChallenge(mode) ? `daily:${dailyDate}:${track}` : mode,
    ...more,
  })
}

/**
 * 메모, 되돌리기, 도움, 체크포인트를 거쳐 끝까지 푸는 변경.
 * 기록을 재생하면 스냅샷과 같아 백업 검사도 통과한다.
 */
export function solving(
  game: NewGame,
  endedAt: string,
  localDate: string,
  progress: Partial<Progress> = {},
): SessionChange {
  const givens = parseGrid(game.givens)!
  const exact = solveExact(givens, undefined, rulesFor(game.variant))
  if (exact.status !== 'unique') throw new Error('풀 수 없는 문제')
  const { solution } = exact
  const blanks = givens.flatMap((given, cell) => (given ? [] : [cell]))
  const [first, second] = blanks as [number, number]
  const events: GameEvent[] = []
  const board = () => replayEvents(givens, events)
  const next = () => ({ seq: events.length + 1, at: events.length * 1000 })
  events.push({ ...next(), type: 'change', kind: 'note', changes: planNotes(board(), [first], 5) })
  events.push({ ...next(), type: 'undo' })
  events.push({ ...next(), type: 'redo' })
  events.push({ ...next(), type: 'hint', hintId: 'h1', technique: 'NAKED_SINGLE' })
  events.push({ ...next(), type: 'explain', cell: second, digit: 3 })
  events.push({ ...next(), type: 'checkpoint', name: '갈림길' })
  const place = planPlace(board(), givens, first, solution[first]!, true)
  events.push({ ...next(), type: 'change', kind: 'place', changes: place })
  const rest = blanks.slice(1).map(cell => ({ cell, digit: solution[cell]! }))
  events.push({ ...next(), type: 'change', kind: 'sweep', changes: planSweep(board(), rest) })
  events.push({ ...next(), type: 'finish', localDate })
  const { values, notes, revision } = board()
  return {
    sessionId: game.id,
    expectedRevision: 0,
    revision: 1,
    snapshot: { ...game.snapshot, values: formatGrid(values), notes, boardRevision: revision },
    progress: { ...turn(game.id, 0).progress, ...progress },
    events,
    updatedAt: endedAt,
  }
}

interface Finish extends Partial<Progress> {
  endedAt?: string
  localDate?: string
}

/** 판을 시작해 바로 완주한다. */
async function finish(
  repository: ISudokuRepository,
  id: string,
  more: Partial<NewGame> = {},
  { endedAt = time(1), localDate = '2026-12-23', ...progress }: Finish = {},
): Promise<SessionChange> {
  const game = realGame(id, more)
  await repository.startGame(game)
  const change = solving(game, endedAt, localDate, progress)
  await repository.finishGame(change, RESULT)
  return change
}

const daily = (dailyDate: string, track: Track = 'standard'): Partial<NewGame> => ({
  mode: 'daily',
  dailyDate,
  track,
})
const trail = (technique: TechniqueCode, trailStep: TrailStep): Partial<NewGame> => ({
  mode: 'trail',
  technique,
  trailStep,
})
const codes = async (repository: ISudokuRepository): Promise<string[]> =>
  (await repository.getAchievements()).map(({ code }) => code).sort()

/** 현지 시각으로 만든 UTC 시각. 자정 경계를 어느 시간대에서나 같게 시험한다. */
const localTime = (month: number, date: number, hour: number, minute = 0): string =>
  new Date(2026, month - 1, date, hour, minute).toISOString()

const NOW = time(59)

/** 저장하는 종류를 하나씩 모두 담는다. */
async function fill(repository: ISudokuRepository): Promise<void> {
  await finish(repository, 'done', { difficulty: 'hard' }, { hintsUsed: 1 })
  await finish(repository, 'day', daily('2026-12-23'), { endedAt: time(2) })
  await finish(repository, 'way', trail('X_WING', 'gate'), { endedAt: time(3) })
  await repository.startGame(realGame('left'))
  await repository.startGame(realGame('now', { startedAt: time(5) }), 'left')
  await repository.completeLesson('NAKED_PAIR', time(6))
  await repository.recordPractice(attempt('p1', 'X_WING', 1))
  await repository.saveSettings(SETTINGS)
}

const attempt = (
  id: string,
  technique: TechniqueCode,
  minute: number,
  more: Partial<PracticeAttempt> = {},
): PracticeAttempt => ({
  id,
  technique,
  drillId: 'd1',
  firstTry: true,
  assisted: false,
  completedAt: time(minute),
  ...more,
})

const activeIds = async (repository: ISudokuRepository): Promise<string[]> =>
  (await repository.listActiveSessions()).map(session => session.id)

const EVERYTHING = { from: '0000', to: '9999' }

export const scenarios: readonly Scenario[] = [
  {
    name: '새 저장소는 비어 있다',
    async run({ create }) {
      const repository = await create()
      same(await repository.listActiveSessions(), [], '진행 중인 판')
      same(await repository.loadSession('없음'), null, '없는 판')
      same(await repository.getRings(EVERYTHING), [], '나이테')
      same(await repository.listPlayedPuzzles('easy'), [], '푼 문제')
      same(await repository.loadSettings(), null, '설정')
      same(await repository.getRecentResults('classic', 'easy', 5), [], '최근 결과')
      same(await repository.takeReservedPuzzle('easy'), null, '예비 문제')
      same(await repository.getFitGames(), [], '맞춤의 근거')
      same(await repository.peekFitPuzzle(), null, '맞춤 예비 미리 보기')
      same(await repository.takeFitPuzzle(), null, '맞춤 예비')
      same(await repository.getDailyPuzzle('v1:daily'), null, '오늘의 도전 문제')
      same(await repository.getStatsSummary(), { groups: [] }, '통계')
      same(await repository.listDailyRecords(), [], '오늘의 도전 기록')
      same(await repository.getDailyMonthRecords('2026-12'), [], '이번 달 기록')
      same(await repository.getAchievements(), [], '업적')
      same(await repository.getTrail(), [], '숲길')
      same(await repository.getPracticeSummary(), [], '연습')
    },
  },
  {
    name: '저장한 판과 기록을 다시 열어도 그대로 읽는다',
    async run({ create, reopen }) {
      const first = await create()
      await first.startGame(newGame('a'))
      const [one, two] = [turn('a', 0), turn('a', 1)]
      await first.saveTurn(one)
      await first.saveTurn(two)

      const again = await reopen()
      const session = await again.loadSession('a')
      same(session?.events, [...one.events, ...two.events], '이벤트')
      same(session?.game.snapshot, two.snapshot, '스냅샷')
      same(session?.game.revision, 2, '저장 버전')
      same(session?.game.elapsedMs, 2000, '경과 시간')
      const [summary] = await again.listActiveSessions()
      same(summary?.values, two.snapshot.values, '요약의 현재 값')
      same(summary?.updatedAt, two.updatedAt, '요약의 시각')
    },
  },
  {
    name: '진행 중인 판이 있으면 교체할 판을 지정해야 새로 시작한다',
    async run({ create }) {
      const repository = await create()
      await repository.startGame(newGame('a'))
      await repository.saveTurn(turn('a', 0))
      await rejects(repository.startGame(newGame('b')), '지정 없는 시작', 'ConflictError')
      same(await activeIds(repository), ['a'], '거절된 뒤 진행 중인 판')
      same(await repository.loadSession('b'), null, '거절된 판')

      await repository.startGame(newGame('b', { startedAt: time(30) }), 'a')
      same(await activeIds(repository), ['b'], '교체 뒤 진행 중인 판')
      const old = await repository.loadSession('a')
      same(old?.game.status, 'abandoned', '이전 판의 상태')
      same(old?.game.endedAt, time(30), '이전 판을 그만둔 시각')
      same(old?.game.activeSlot, undefined, '이전 판의 슬롯')
      same(old?.events.length, 1, '이전 판의 기록')
      await rejects(repository.startGame(newGame('c'), 'a'), '끝난 판을 교체', 'ConflictError')
      await rejects(repository.startGame(newGame('c'), '없음'), '없는 판을 교체', 'ConflictError')
      same(await activeIds(repository), ['b'], '교체에 실패한 뒤')
    },
  },
  {
    name: '쓰기에 실패하면 판과 기록이 함께 이전 상태로 남고, 이어서 저장할 수 있다',
    async run({ create, reopen }) {
      const repository = await create()
      await repository.startGame(newGame('a'))
      await repository.saveTurn(turn('a', 0))
      const before = await repository.loadSession('a')

      const good = turn('a', 1)
      // 복제할 수 없는 값을 넣어 판을 쓴 다음 기록을 쓰는 중에 실패하게 한다.
      const broken = { ...good.events[0]!, seq: 3, extra: () => {} } as unknown as GameEvent
      await rejects(
        repository.saveTurn({ ...good, events: [good.events[0]!, broken] }),
        '기록 쓰기 실패',
      )
      same(await repository.loadSession('a'), before, '실패한 뒤의 판')
      same(await (await reopen()).loadSession('a'), before, '다시 열었을 때의 판')

      await repository.saveTurn(good)
      same((await repository.loadSession('a'))?.events.length, 2, '재시도 뒤 기록')
    },
  },
  {
    name: '같은 변경을 다시 보내면 성공으로 처리하고 기록을 늘리지 않는다',
    async run({ create }) {
      const repository = await create()
      await repository.startGame(newGame('a'))
      const change = turn('a', 0)
      await repository.saveTurn(change)
      await repository.saveTurn(structuredClone(change))
      const session = await repository.loadSession('a')
      same(session?.events.length, 1, '기록 수')
      same(session?.game.revision, 1, '저장 버전')

      const other = turn('a', 0, { snapshot: { ...change.snapshot, memo: true } })
      await rejects(repository.saveTurn(other), '버전은 같고 내용이 다른 변경', 'ConflictError')
    },
  },
  {
    name: '과거 버전이거나 건너뛴 버전, 없는 판의 쓰기를 거절한다',
    async run({ create }) {
      const repository = await create()
      await repository.startGame(newGame('a'))
      await repository.saveTurn(turn('a', 0))
      await repository.saveTurn(turn('a', 1))
      const before = await repository.loadSession('a')
      await rejects(repository.saveTurn(turn('a', 0)), '과거 버전', 'ConflictError')
      await rejects(repository.saveTurn(turn('a', 5)), '건너뛴 버전', 'ConflictError')
      await rejects(repository.saveTurn(turn('없음', 0)), '없는 판', 'ConflictError')
      same(await repository.loadSession('a'), before, '거절한 뒤의 판')
    },
  },
  {
    name: '두 연결에서 같은 판을 쓰면 늦은 쪽이 충돌하고 먼저 쓴 내용이 남는다',
    async run({ create, reopen }) {
      const early = await create()
      await early.startGame(newGame('a'))
      const late = await reopen()
      const mine = turn('a', 0)
      await early.saveTurn(mine)
      const theirs = turn('a', 0, { snapshot: { ...mine.snapshot, values: GIVENS } })
      await rejects(late.saveTurn(theirs), '늦은 쓰기', 'ConflictError')
      same((await late.loadSession('a'))?.game.snapshot, mine.snapshot, '남은 내용')

      const results = await Promise.allSettled([
        early.saveTurn(turn('a', 1)),
        late.saveTurn(turn('a', 1, { updatedAt: time(59) })),
      ])
      const statuses = results.map(result => result.status).sort()
      same(statuses, ['fulfilled', 'rejected'], '동시에 쓴 결과')
      same((await early.loadSession('a'))?.events.length, 2, '동시에 쓴 뒤 기록')
    },
  },
  {
    name: '완주 요청을 다시 보내도 한 번만 반영하고, 끝난 판은 더 쓸 수 없다',
    async run({ create }) {
      const repository = await create()
      await repository.startGame(newGame('a'))
      const change = turn('a', 0)
      await repository.finishGame(change, RESULT)
      await repository.finishGame(structuredClone(change), structuredClone(RESULT))
      const session = await repository.loadSession('a')
      same(session?.game.status, 'completed', '상태')
      same(session?.game.result, RESULT, '결과')
      same(session?.game.endedAt, change.updatedAt, '끝난 시각')
      same(session?.events.length, 1, '기록 수')
      same((await repository.getRings(EVERYTHING)).length, 1, '나이테 수')
      await rejects(repository.saveTurn(turn('a', 1)), '끝난 판에 저장', 'ConflictError')
      await rejects(
        repository.finishGame(turn('a', 1), RESULT),
        '끝난 판을 다시 완주',
        'ConflictError',
      )
      same(await repository.listActiveSessions(), [], '진행 중인 판')
      await repository.startGame(newGame('b'))
      same(await activeIds(repository), ['b'], '끝난 뒤 새 판')
    },
  },
  {
    name: '그만둔 판은 슬롯을 비우고 나이테에 들어가지 않는다',
    async run({ create }) {
      const repository = await create()
      await repository.startGame(newGame('a'))
      await repository.finishGame(turn('a', 0), 'abandoned')
      same((await repository.loadSession('a'))?.game.status, 'abandoned', '상태')
      same(await repository.listActiveSessions(), [], '진행 중인 판')
      same(await repository.getRings(EVERYTHING), [], '나이테')
    },
  },
  {
    name: '나이테는 끝난 순서대로, 시작 시각 이상 끝 시각 미만만 돌려준다',
    async run({ create }) {
      const repository = await create()
      // 끝난 순서가 저장한 순서나 ID 순서와 다르게 한다.
      for (const [id, minute] of [['c', 20], ['a', 40], ['b', 10], ['d', 30]] as const) {
        await repository.startGame(newGame(id))
        const change = turn(id, 0, { updatedAt: time(minute) })
        await repository.finishGame(change, { ...RESULT, ring: [minute] })
      }
      const ids = async (from: number, to: number): Promise<string[]> =>
        (await repository.getRings({ from: time(from), to: time(to) })).map(ring => ring.id)
      same(await ids(0, 59), ['b', 'c', 'd', 'a'], '전체')
      same(await ids(10, 40), ['b', 'c', 'd'], '처음 포함, 끝 제외')
      const [ring] = await repository.getRings({ from: time(40), to: time(41) })
      same(
        ring,
        {
          id: 'a',
          puzzleId: 'p-a',
          endedAt: time(40),
          elapsedMs: 1000,
          mistakes: 0,
          hintsUsed: 0,
          directReveals: 0,
          usedNotes: false,
          mode: 'classic',
          difficulty: 'easy',
          ring: [40],
          seals: RESULT.seals,
          knotCount: 1,
        },
        '나이테 내용',
      )
    },
  },
  {
    name: '푼 문제는 난이도별로 최근에 시작한 것부터, 중복 없이 돌려준다',
    async run({ create }) {
      const repository = await create()
      let previous: string | undefined
      const start = async (id: string, puzzleId: string, difficulty: Difficulty, at: number) => {
        await repository.startGame(
          newGame(id, { puzzleId, difficulty, startedAt: time(at) }),
          previous,
        )
        previous = id
      }
      await start('3', 'p1', 'easy', 1)
      await start('1', 'p2', 'easy', 2)
      await start('2', 'h1', 'hard', 3)
      await start('0', 'p3', 'easy', 4)
      await start('4', 'p1', 'easy', 5)
      same(await repository.listPlayedPuzzles('easy'), ['p1', 'p3', 'p2'], '초급')
      same(await repository.listPlayedPuzzles('hard'), ['h1'], '상급')
      same(await repository.listPlayedPuzzles('master'), [], '마스터')

      await repository.startGame(realGame('5', { ...daily('2026-12-23'), puzzleId: 'd1' }))
      await repository.startGame(realGame('6', { mode: 'custom', puzzleId: 'c1' }))
      same(await repository.listPlayedPuzzles('easy'), ['p1', 'p3', 'p2'], '클래식만')
    },
  },
  {
    name: '설정을 덮어쓰고 다시 열어도 마지막 값을 읽는다',
    async run({ create, reopen }) {
      const repository = await create()
      const settings = { ...SETTINGS }
      await repository.saveSettings(settings)
      const changed: PersistedSettings = { ...settings, largeNotes: true, lastDifficulty: 'master' }
      await repository.saveSettings(changed)
      changed.showConflicts = false
      same(
        await (await reopen()).loadSettings(),
        { ...changed, showConflicts: true },
        '다시 읽은 설정',
      )
    },
  },
  {
    name: '모드마다 슬롯이 달라 함께 진행하고, 요약에 날짜와 정거장을 담는다',
    async run({ create, reopen }) {
      const repository = await create()
      await repository.startGame(newGame('a'))
      await repository.startGame(realGame('b', daily('2026-12-23')))
      await repository.startGame(realGame('c', daily('2026-12-23', 'easy')))
      await repository.startGame(realGame('d', trail('X_WING', 'board2')))
      await rejects(
        repository.startGame(realGame('e', daily('2026-12-23'))),
        '같은 날짜와 트랙',
        'ConflictError',
      )
      const sessions = await (await reopen()).listActiveSessions()
      same(
        sessions
          .map(s => [s.id, s.mode, s.dailyDate, s.track, s.technique, s.trailStep].join(' '))
          .sort(),
        [
          'a classic    ',
          'b daily 2026-12-23 standard  ',
          'c daily 2026-12-23 easy  ',
          'd trail   X_WING board2',
        ],
        '진행 중인 판',
      )
    },
  },
  {
    name: '나이테에는 모든 모드의 완주한 판이 들어간다',
    async run({ create }) {
      const repository = await create()
      await finish(repository, 'a', daily('2026-12-23'), { endedAt: time(1) })
      await finish(repository, 'b', trail('X_WING', 'gate'), { endedAt: time(2) })
      await finish(repository, 'c', { mode: 'custom' }, { endedAt: time(3) })
      const rings = await repository.getRings(EVERYTHING)
      same(
        rings.map(r => [r.mode, r.dailyDate, r.technique].join(' ')),
        ['daily 2026-12-23 ', 'trail  X_WING', 'custom  '],
        '나이테',
      )
    },
  },
  {
    name: '최근 결과는 같은 모드와 난이도에서 완주한 판만 최근 것부터 정한 수만큼 준다',
    async run({ create }) {
      const repository = await create()
      // b와 c는 같은 시각에 끝났다.
      for (const [id, minute] of [['c', 20], ['a', 40], ['b', 20], ['d', 30]] as const) {
        await finish(repository, id, {}, { endedAt: time(minute), elapsedMs: minute, mistakes: 2 })
      }
      await finish(repository, 'e', { difficulty: 'hard' }, { endedAt: time(50) })
      await finish(repository, 'f', { mode: 'custom' }, { endedAt: time(50) })
      await repository.startGame(realGame('g'))
      await repository.finishGame(turn('g', 0, { updatedAt: time(55) }), 'abandoned')
      const recent = await repository.getRecentResults('classic', 'easy', 9)
      same(recent.map(({ id }) => id), ['a', 'd', 'c', 'b'], '순서')
      same(
        (await repository.getRecentResults('classic', 'easy', 1))[0],
        {
          id: 'a',
          endedAt: time(40),
          elapsedMs: 40,
          mistakes: 2,
          hintsUsed: 0,
          directReveals: 0,
          usedNotes: false,
        },
        '내용',
      )
    },
  },
  {
    name: '예비 문제는 난이도마다 하나이고 꺼내면 사라진다. 오늘의 도전 문제는 남는다',
    async run({ create, reopen }) {
      const repository = await create()
      const puzzle = (id: string, difficulty: Difficulty): Puzzle => ({
        id,
        version: 'v1',
        seed: id,
        difficulty,
        givens: GIVENS,
        knots: 2,
      })
      await repository.putReservedPuzzle(puzzle('one', 'hard'))
      await repository.putReservedPuzzle(puzzle('two', 'hard'))
      await repository.putReservedPuzzle(puzzle('three', 'easy'))
      const again = await reopen()
      same(await again.peekReservedPuzzle('hard'), puzzle('two', 'hard'), '미리 보기')
      same(await again.takeReservedPuzzle('hard'), puzzle('two', 'hard'), '꺼낸 문제')
      same(await again.takeReservedPuzzle('hard'), null, '다시 꺼내기')
      same((await again.peekReservedPuzzle('easy'))?.id, 'three', '다른 난이도')

      const seed = 'v1:daily:classic:2026-12-23:standard:hard'
      await repository.putDailyPuzzle(seed, puzzle(seed, 'hard'))
      same(await again.getDailyPuzzle(seed), puzzle(seed, 'hard'), '오늘의 도전 문제')
      same(await again.getDailyPuzzle(seed), puzzle(seed, 'hard'), '다시 읽기')
    },
  },
  {
    name: '맞춤의 근거는 클래식과 도전에서 완주했거나 그만둔 판이다',
    async run({ create, reopen }) {
      const repository = await create()
      const rating: NewGame['rating'] = {
        version: 'v1',
        maxTier: 2,
        knots: 1,
        path: (['FULL_HOUSE', 'NAKED_SINGLE', 'NAKED_PAIR', 'HIDDEN_SINGLE_BOX'] as const).map(
          technique => ({ technique, cells: [], digits: 0, units: [], eliminations: [] }),
        ),
      }
      await finish(
        repository,
        'a',
        { rating, difficulty: 'medium', checked: true },
        { endedAt: time(1), elapsedMs: 700, hintsUsed: 2, mistakes: 3 },
      )
      await finish(repository, 'b', daily('2026-12-23'))
      await finish(repository, 'c', { mode: 'weekly', dailyDate: '2026-12-20', track: 'week' })
      await finish(repository, 'd', { mode: 'monthly', dailyDate: '2026-12-01', track: 'month' })
      await finish(repository, 'e', trail('X_WING', 'gate'))
      await finish(repository, 'f', { mode: 'custom' })
      await finish(repository, 'g', { mode: 'diagonal' })
      await finish(repository, 'h', { mode: 'killer' })
      await repository.startGame(realGame('i', { rating }))
      await repository.saveTurn(turn('i', 0))
      // 새 판에 자리를 내준 i는 그만둔 판이고, j는 아직 푸는 중이다.
      await repository.startGame(realGame('j', { startedAt: time(9) }), 'i')
      const games = await (await reopen()).getFitGames()
      games.sort((x, y) => (x.id < y.id ? -1 : 1))
      same(games.map(({ id }) => id), ['a', 'b', 'c', 'd', 'i'], '세는 판')
      same(
        games[0],
        {
          id: 'a',
          puzzleId: PUZZLE.id,
          difficulty: 'medium',
          completed: true,
          endedAt: time(1),
          elapsedMs: 700,
          hintsUsed: 2,
          mistakes: 3,
          checked: true,
          weight: 280 / 60,
        },
        '완주한 판',
      )
      same(
        games[4],
        {
          id: 'i',
          puzzleId: PUZZLE.id,
          difficulty: 'easy',
          completed: false,
          endedAt: time(9),
          elapsedMs: 1000,
          hintsUsed: 0,
          mistakes: 0,
          weight: 280 / 60,
        },
        '그만둔 판',
      )
    },
  },
  {
    name: '맞춤의 예비 문제는 하나이고 꺼내면 사라진다. 난이도의 예비 문제와 섞이지 않고 백업에 없다',
    async run({ create, reopen }) {
      const repository = await create()
      const fit = (id: string, difficulty: Difficulty): FitPuzzle => ({
        puzzle: { id, version: 'v1', seed: id, difficulty, givens: GIVENS, knots: 2 },
        weight: 20.5,
        wanted: 19,
      })
      await repository.putReservedPuzzle(fit('plain', 'hard').puzzle)
      await repository.putFitPuzzle(fit('fit-one', 'easy'))
      await repository.putFitPuzzle(fit('fit-two', 'hard'))
      const again = await reopen()
      const backup = JSON.stringify(await again.exportBackupBundle(NOW))
      same(backup.includes('fit-two'), false, '백업에 들어갔는지')
      same(await again.peekFitPuzzle(), fit('fit-two', 'hard'), '미리 보기')
      same(await again.takeFitPuzzle(), fit('fit-two', 'hard'), '꺼낸 문제')
      same(await again.takeFitPuzzle(), null, '다시 꺼내기')
      same(await again.peekFitPuzzle(), null, '꺼낸 뒤 미리 보기')
      same((await again.peekReservedPuzzle('hard'))?.id, 'plain', '상급의 예비 문제')
    },
  },
  {
    name: 'TC-UNIT-10 통계는 모드와 난이도마다 시작, 진행, 완주, 포기를 나누어 센다',
    async run({ create }) {
      const repository = await create()
      await finish(repository, 'a', {}, { endedAt: time(1), elapsedMs: 900, hintsUsed: 1 })
      await finish(repository, 'b', {}, { endedAt: time(2), elapsedMs: 1000, mistakes: 1 })
      await repository.startGame(realGame('c'))
      await repository.finishGame(turn('c', 0), 'abandoned')
      await repository.startGame(realGame('d'))
      await finish(repository, 'e', daily('2026-12-23'), { endedAt: time(3), elapsedMs: 5 })
      const { groups } = await repository.getStatsSummary()
      same(groups.map(g => `${g.mode} ${g.difficulty}`), ['classic easy', 'daily easy'], '묶음')
      same(
        groups[0],
        {
          mode: 'classic',
          difficulty: 'easy',
          started: 4,
          active: 1,
          completed: 2,
          abandoned: 1,
          bestMs: 900,
          bestPureMs: 1000,
          recentAvgMs: 950,
          recentCount: 2,
          noMistake: 1,
          noHint: 1,
          recentPure: { hit: 1, total: 2 },
          recentDirect: { hit: 0, total: 2 },
        },
        '클래식 초급',
      )
      same((await repository.getStatsSummary('daily')).groups, [groups[1]], '모드 하나')
    },
  },
  {
    name: 'TC-UNIT-16 오늘의 도전은 날짜와 트랙마다 완주 횟수와 두 최단 기록을 남긴다',
    async run({ create, reopen }) {
      const repository = await create()
      const day = '2026-12-31'
      const at = (hour: number): Finish => ({ endedAt: localTime(12, 31, hour), localDate: day })
      await finish(repository, 'a', daily(day), { ...at(9), elapsedMs: 700 })
      await finish(repository, 'b', daily(day), { ...at(10), elapsedMs: 500, hintsUsed: 1 })
      await finish(repository, 'c', daily(day, 'easy'), { ...at(11), elapsedMs: 90, hintsUsed: 2 })
      await finish(repository, 'd', daily('2026-12-01'), { ...at(12), elapsedMs: 40 })
      await finish(repository, 'e', daily('2026-11-30'), at(13))
      await finish(repository, 'f', daily('2027-01-01'), {
        endedAt: new Date(2027, 0, 1, 9).toISOString(),
        localDate: '2027-01-01',
      })
      const again = await reopen()
      same(
        await again.getDailyMonthRecords('2026-12'),
        [
          {
            date: '2026-12-01',
            track: 'standard',
            completions: 1,
            bestMs: 40,
            bestPureMs: 40,
            onDay: false,
            firstEndedAt: localTime(12, 31, 12),
          },
          {
            date: day,
            track: 'easy',
            completions: 1,
            bestMs: 90,
            bestPureMs: null,
            onDay: true,
            firstEndedAt: localTime(12, 31, 11),
          },
          {
            date: day,
            track: 'standard',
            completions: 2,
            bestMs: 500,
            bestPureMs: 700,
            onDay: true,
            firstEndedAt: localTime(12, 31, 9),
          },
        ],
        '12월',
      )
      const everything = await again.listDailyRecords()
      same(
        everything.map(({ date }) => date),
        ['2026-11-30', '2026-12-01', day, day, '2027-01-01'],
        '전체',
      )
    },
  },
  {
    name: '주간과 월간 도전은 같은 날에 시작하는 오늘의 도전과 따로 남는다',
    async run({ create, reopen }) {
      const repository = await create()
      const week = { mode: 'weekly', dailyDate: '2026-11-01', track: 'week' } as const
      const month = { mode: 'monthly', dailyDate: '2026-11-01', track: 'month' } as const
      await repository.startGame(realGame('a', week))
      await repository.startGame(realGame('b', month))
      await repository.startGame(realGame('c', daily('2026-11-01')))
      same((await repository.listActiveSessions()).length, 3, '함께 진행하는 판')
      const end = { endedAt: localTime(11, 4, 9), localDate: '2026-11-04' }
      await finish(repository, 'w', { ...week, dailyDate: '2026-11-08' }, end)
      await finish(repository, 'm', { ...month, dailyDate: '2026-10-01' }, end)
      await finish(repository, 'd', daily('2026-11-08', 'easy'), end)
      const again = await reopen()
      same(
        (await again.listDailyRecords()).map(r => `${r.date} ${r.track} ${r.onDay}`),
        ['2026-10-01 month false', '2026-11-08 easy false', '2026-11-08 week false'],
        '도전 기록',
      )
      const rings = await again.getRings({ from: '2026', to: '2027' })
      same(rings.map(r => `${r.mode} ${r.track}`).sort(), ['daily easy', 'monthly month', 'weekly week'], '나이테')
    },
  },
  {
    name: 'TC-UNIT-16 그날 시작해 자정을 넘겨 끝낸 판은 시작한 날짜의 기록이다',
    async run({ create }) {
      const repository = await create()
      const next = { endedAt: localTime(12, 24, 0, 20), localDate: '2026-12-24' }
      await finish(
        repository,
        'a',
        { ...daily('2026-12-23'), startedAt: localTime(12, 23, 23, 50) },
        next,
      )
      // 어제의 판을 자정이 지난 뒤에 시작했다.
      await finish(
        repository,
        'b',
        { ...daily('2026-12-23', 'easy'), startedAt: localTime(12, 24, 0, 5) },
        next,
      )
      const records = await repository.listDailyRecords()
      same(
        records.map(r => `${r.date} ${r.track} ${r.onDay}`),
        ['2026-12-23 easy false', '2026-12-23 standard true'],
        '날짜와 당일 완주',
      )
    },
  },
  {
    name: 'TC-UNIT-16 완주 요청을 다시 보내도 기록과 업적이 한 번만 바뀐다',
    async run({ create, reopen }) {
      const repository = await create()
      const change = await finish(repository, 'a', daily('2026-12-23'))
      const before = await repository.exportBackupBundle(NOW)
      await repository.finishGame(change, RESULT)
      await (await reopen()).finishGame(change, RESULT)
      same(await repository.exportBackupBundle(NOW), before, '다시 보낸 뒤')
      same(before.dailies[0]?.completions, 1, '완주 횟수')
    },
  },
  {
    name: '완주를 쓰다가 실패하면 판, 오늘의 도전 기록, 업적이 모두 그대로다',
    async run({ create }) {
      const repository = await create()
      const game = realGame('a', daily('2026-12-23'))
      await repository.startGame(game)
      const before = await repository.exportBackupBundle(NOW)
      const good = solving(game, time(1), '2026-12-23')
      const broken = { ...good.events[0]!, extra: () => {} } as unknown as GameEvent
      await rejects(
        repository.finishGame({ ...good, events: [...good.events, broken] }, RESULT),
        '완주 쓰기 실패',
      )
      same(await repository.exportBackupBundle(NOW), before, '실패한 뒤')
      await repository.finishGame(good, RESULT)
      same((await repository.listDailyRecords()).length, 1, '재시도 뒤 기록')
      same(await codes(repository), ['FIRST_STEP', 'SPEED_BREEZE'], '재시도 뒤 업적')
    },
  },
  {
    name: '숲길은 판과 관문을 따로 남기고, 힌트를 쓴 관문은 통과로 치지 않는다',
    async run({ create, reopen }) {
      const repository = await create()
      await finish(repository, 'a', trail('X_WING', 'gate'), { endedAt: time(1), hintsUsed: 1 })
      same(await repository.getTrail(), [], '힌트를 쓴 관문')
      await finish(repository, 'b', trail('X_WING', 'board2'), { endedAt: time(2), hintsUsed: 3 })
      await finish(repository, 'c', trail('X_WING', 'gate'), { endedAt: time(3) })
      const station = {
        technique: 'X_WING',
        lesson: false,
        boards: [false, true],
        gate: true,
        updatedAt: time(3),
      }
      same(await repository.getTrail(), [station], '관문 통과')

      await finish(repository, 'd', trail('X_WING', 'gate'), { endedAt: time(4), hintsUsed: 1 })
      same(await repository.getTrail(), [station], '통과한 뒤 힌트를 쓴 재도전')
      await repository.completeLesson('X_WING', time(5))
      await repository.completeLesson('X_WING', time(6))
      await repository.completeLesson('NAKED_PAIR', time(7))
      same(
        await (await reopen()).getTrail(),
        [
          {
            technique: 'NAKED_PAIR',
            lesson: true,
            boards: [false, false],
            gate: false,
            updatedAt: time(7),
          },
          { ...station, lesson: true, updatedAt: time(5) },
        ],
        '배우기까지 마친 뒤',
      )
    },
  },
  {
    name: 'TC-UNIT-10 업적은 처음 충족한 판으로 한 번만 해금한다',
    async run({ create, reopen }) {
      const repository = await create()
      const hard = { difficulty: 'hard' } as const
      await finish(repository, 'a', hard, { endedAt: time(1), hintsUsed: 1, usedNotes: true })
      same(await codes(repository), ['FIRST_STEP'], '첫 판')
      await finish(repository, 'b', hard, { endedAt: time(2) })
      await finish(repository, 'c', hard, { endedAt: time(3) })
      same(
        await (await reopen()).getAchievements(),
        [
          { code: 'FIRST_STEP', unlockedAt: time(1), gameId: 'a' },
          { code: 'MENTAL_MATH', unlockedAt: time(2), gameId: 'b' },
          { code: 'PURE_MIND_HARD', unlockedAt: time(2), gameId: 'b' },
        ],
        '업적',
      )
    },
  },
  {
    name: 'TC-UNIT-10 오늘의 도전 7일 연속과 숲길 관문 6곳은 저장된 기록까지 합쳐 해금한다',
    async run({ create }) {
      const repository = await create()
      const start = new Date(2026, 11, 28)
      for (let i = 0; i < 7; i++) {
        same((await codes(repository)).includes('DAILY_STREAK_7'), false, `${i}일째`)
        const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i, 12)
        const localDate = localDateOf(date.toISOString())
        const endedAt = date.toISOString()
        await finish(repository, `d${i}`, daily(localDate), { endedAt, localDate })
      }
      same((await codes(repository)).includes('DAILY_STREAK_7'), true, '7일째')

      const stations: TechniqueCode[] = [
        'HIDDEN_SINGLE_LINE',
        'POINTING_PAIR',
        'BOX_LINE_REDUCTION',
        'NAKED_PAIR',
        'HIDDEN_PAIR',
        'NAKED_TRIPLE',
      ]
      for (const technique of stations) {
        same((await codes(repository)).includes('TRAIL_HALF'), false, technique)
        await finish(repository, technique, trail(technique, 'gate'))
      }
      same((await codes(repository)).includes('TRAIL_HALF'), true, '여섯 번째 관문')
      same((await codes(repository)).includes('TRAIL_END'), false, '끝까지는 아직')
    },
  },
  {
    name: '연습은 기법마다 최근 10회의 성공을 세고, 같은 시도를 다시 보내도 한 번만 센다',
    async run({ create, reopen }) {
      const repository = await create()
      // 저장한 순서와 푼 순서가 다르다. 가장 오래된 1회는 최근 10회에서 빠진다.
      for (let i = 11; i >= 1; i--) {
        await repository.recordPractice(attempt(`x${i}`, 'X_WING', i, { firstTry: i !== 1 }))
      }
      await repository.recordPractice(attempt('x11', 'X_WING', 11, { assisted: true }))
      await repository.recordPractice(attempt('n1', 'NAKED_PAIR', 1, { firstTry: false }))
      same(
        await (await reopen()).getPracticeSummary(),
        [
          { technique: 'NAKED_PAIR', total: 1, recent: { hit: 0, total: 1 } },
          { technique: 'X_WING', total: 11, recent: { hit: 9, total: 10 } },
        ],
        '연습 요약',
      )
    },
  },
  {
    name: 'TC-UNIT-11 백업을 JSON으로 내보냈다가 가져오면 모든 데이터가 같다',
    async run({ create, reopen }) {
      const repository = await create()
      await fill(repository)
      const saved = await repository.exportBackupBundle(NOW)
      same(saved.games.map(({ id }) => id), ['day', 'done', 'left', 'now', 'way'], '판')
      same(saved.exportedAt, NOW, '내보낸 시각')
      const text = JSON.stringify(saved)

      // 다른 기록이 쌓이고 설정이 바뀐 저장소에 가져온다.
      await finish(repository, 'extra', daily('2026-12-20'), { endedAt: time(9) })
      await repository.finishGame(turn('now', 0), 'abandoned')
      await repository.recordPractice(attempt('p2', 'X_WING', 9))
      await repository.saveSettings({ ...SETTINGS, theme: 'paper' })
      await repository.importBackupBundle(JSON.parse(text))
      const again = await reopen()
      same(await again.exportBackupBundle(NOW), JSON.parse(text), '가져온 뒤')
      same(await again.loadSession('extra'), null, '백업에 없던 판')

      // 이어서 쓰고 읽을 수 있다.
      same(await activeIds(again), ['now'], '진행 중인 판')
      same((await again.getRecentResults('classic', 'hard', 5))[0]?.id, 'done', '최근 결과')
      same(await again.loadSettings(), SETTINGS, '설정')
      await again.saveTurn(turn('now', 0))
      same((await again.loadSession('now'))?.events.length, 1, '이어서 저장한 기록')
    },
  },
  {
    name: 'TC-UNIT-23 읽은 기록으로 계산한 것만 쓰고, 도중에 실패하면 그대로 둔다',
    async run({ create, reopen }) {
      const repository = await create()
      await fill(repository)
      const before = await repository.exportBackupBundle(NOW)
      await repository.rewrite(present => {
        same(makeBackup(present, NOW), before, '읽은 기록')
        return null
      })
      await rejects(
        repository.rewrite(() => {
          throw new Error('계산 실패')
        }),
        '계산 실패',
      )
      same(await repository.exportBackupBundle(NOW), before, '쓰지 않은 뒤')

      // 같은 자리의 새 판을 앞에 두어도 자리를 먼저 비운다.
      const next = realGame('next', { startedAt: time(30), updatedAt: time(30) })
      const { activeSlot: _slot, ...now } = before.games.find(({ id }) => id === 'now')!
      const events = turn('now', 0).events
      const practice = [attempt('p9', 'NAKED_PAIR', 9)]
      await repository.rewrite(() => ({
        sessions: [
          { game: next, events: [] },
          { game: { ...now, status: 'abandoned', endedAt: time(30) }, events },
        ],
        dailies: [],
        achievements: [],
        trail: [],
        practice,
      }))
      const again = await reopen()
      same(await activeIds(again), ['next'], '진행 중인 판')
      const left = await again.loadSession('now')
      same([left?.game.status, left?.events], ['abandoned', events], '그만둔 판')
      const after = await again.exportBackupBundle(NOW)
      same(after.games.length, before.games.length + 1, '판의 수')
      same(after.practice.length, before.practice.length + 1, '연습의 수')
      same([after.dailies, after.trail, after.settings], [before.dailies, before.trail, before.settings], '나머지')
    },
  },
  {
    name: 'TC-UNIT-11 잘못된 백업은 이유와 함께 거절하고 기존 데이터를 그대로 둔다',
    async run({ create }) {
      const repository = await create()
      await fill(repository)
      const saved = await repository.exportBackupBundle(NOW)
      const wrong: Record<string, (b: SudokuBackupBundleV1) => void> = {
        '다른 버전': b => Object.assign(b, { schemaVersion: 2 }),
        '80자 문제': b => (b.games[0]!.givens = b.games[0]!.givens.slice(1)),
        '잘못된 메모': b => (b.games[0]!.snapshot.notes[3] = 512),
        '없는 판의 기록': b => (b.events.ghost = []),
        '빠진 기록': b => delete b.events[b.games[0]!.id],
      }
      for (const [what, spoil] of Object.entries(wrong)) {
        const bundle = structuredClone(saved)
        spoil(bundle)
        await rejects(repository.importBackupBundle(bundle), what, 'BackupError')
      }
      same(await repository.exportBackupBundle(NOW), saved, '거절한 뒤의 데이터')
    },
  },
]
