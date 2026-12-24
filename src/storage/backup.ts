import { formatGrid, isSolved, parseGrid } from '../engine/board.ts'
import { solveExact } from '../engine/exactSolver.ts'
import { challengeMode, isChallenge, periodStart } from '../engine/seed.ts'
import { rulesFor } from '../engine/topology.ts'
import type {
  Cage,
  Difficulty,
  Elimination,
  Rating,
  SolveStep,
  TechniqueCode,
  Tier,
  VariantPayload,
} from '../engine/types.ts'
import {
  type CellChange,
  type ChangeKind,
  type GameEvent,
  replayEvents,
} from '../state/gameModel.ts'
import { compareText, localDateOf } from './stats.ts'
import type {
  AchievementCode,
  AchievementRecord,
  DailyRecord,
  DigitSize,
  GameMode,
  GameRecord,
  GameResult,
  Knot,
  PersistedSettings,
  PracticeAttempt,
  Seals,
  Snapshot,
  SudokuBackupBundleV1,
  ThemeId,
  Track,
  TrailRecord,
  TrailStep,
} from './types.ts'

/** 가져올 수 없는 백업이다. message는 화면에 그대로 보여 준다. 기존 데이터는 그대로 있다. */
export class BackupError extends Error {
  override name = 'BackupError'
}

/** 완주 천 판이면 약 28MB다. 다른 파일을 잘못 골랐을 때 앱이 멈추는 것만 막는다. */
export const MAX_BYTES = 300 * 1024 * 1024

/** 이름의 최대 글자 수 */
export const NAME_MAX = 20

/** 두 기록에 이름이 모두 있고 서로 다르면 가져온 쪽에 적힌 이름 */
export function otherNameOf(mine: string | undefined, incoming: Contents): string | null {
  // 이름이 생기기 전에 만든 백업의 설정에는 이 항목이 없다.
  const theirs = incoming.settings?.playerName
  return mine && theirs && mine !== theirs ? theirs : null
}

export type Contents = Omit<SudokuBackupBundleV1, 'app' | 'schemaVersion' | 'exportedAt'>

/** 저장소에서 읽은 순서와 상관없이 같은 데이터는 같은 백업이 되게 정리한다. */
export function makeBackup(contents: Contents, now: string): SudokuBackupBundleV1 {
  const { games, events, dailies, achievements, trail, practice, settings } = contents
  return {
    app: 'sonamu-sudoku',
    schemaVersion: 1,
    exportedAt: now,
    games: [...games].sort((a, b) => compareText(a.id, b.id)),
    events,
    dailies: [...dailies].sort((a, b) => compareText(dailyKey(a), dailyKey(b))),
    achievements: [...achievements].sort((a, b) => compareText(a.code, b.code)),
    trail: [...trail].sort((a, b) => compareText(a.technique, b.technique)),
    practice: [...practice].sort((a, b) => compareText(a.id, b.id)),
    settings,
  }
}

const dailyKey = ({ date, track }: { date?: string; track?: Track }): string => `${date} ${track}`

/* ---------- 형식 검사 ---------- */

/** 형식이 맞지 않는 값. 바깥으로 나가며 위치를 앞에 붙인다 */
class Invalid extends Error {
  path: (string | number)[] = []
}

/** 값이 맞으면 아는 항목만 담은 새 값을 돌려주고, 아니면 Invalid를 던진다. */
type Check<T> = (value: unknown) => T

function inside<T>(key: string | number, read: () => T): T {
  try {
    return read()
  } catch (error) {
    if (error instanceof Invalid) error.path.unshift(key)
    throw error
  }
}

const matching =
  <T>(test: (value: unknown) => boolean): Check<T> =>
  value => {
    if (!test(value)) throw new Invalid()
    return value as T
  }

const flag = matching<boolean>(value => typeof value === 'boolean')
const text = matching<string>(v => typeof v === 'string' && v.length > 0 && v.length <= 1000)
const integer = (min: number, max = Number.MAX_SAFE_INTEGER): Check<number> =>
  matching(v => Number.isInteger(v) && (v as number) >= min && (v as number) <= max)
const amount = (min: number, max = Number.MAX_SAFE_INTEGER): Check<number> =>
  matching(v => Number.isFinite(v) && (v as number) >= min && (v as number) <= max)
const oneOf = <T>(...allowed: readonly T[]): Check<T> => matching(v => allowed.includes(v as T))
const grid = matching<string>(v => typeof v === 'string' && parseGrid(v) !== null)
/** 저장할 때 쓰는 toISOString()의 형식만 받는다. 색인이 문자열 순서로 정렬하기 때문이다 */
const time = matching<string>(
  v => typeof v === 'string' && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString() === v,
)
/** 2월 30일처럼 없는 날짜는 Date가 다음 달로 넘기므로 되돌려 비교한다 */
const day = matching<string>(v => {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const date = new Date(`${v}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(v)
})

const maybe =
  <T>(check: Check<T>): Check<T | undefined> =>
  value =>
    value === undefined ? undefined : check(value)
const orNull =
  <T>(check: Check<T>): Check<T | null> =>
  value =>
    value === null ? null : check(value)

const TOO_LARGE = '백업에 담긴 기록이 너무 많아 가져올 수 없습니다.'

const list =
  <T>(item: Check<T>, max: number, min = 0): Check<T[]> =>
  value => {
    if (!Array.isArray(value) || value.length < min) throw new Invalid()
    if (value.length > max) throw new BackupError(TOO_LARGE)
    return value.map((one, i) => inside(i, () => item(one)))
  }

type Fields<T> = { [K in keyof T]-?: Check<T[K]> }

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** 타입의 모든 항목을 검사하게 한다. 항목이 늘었는데 빠뜨리면 컴파일되지 않는다. */
const record =
  <T extends object>(fields: Fields<T>): Check<T> =>
  value => {
    if (!isObject(value)) throw new Invalid()
    const result: Partial<T> = {}
    for (const key in fields) {
      const one = inside(key, () => fields[key](value[key]))
      if (one !== undefined) result[key] = one
    }
    return result as T
  }

const cell = integer(0, 80)
const digit = integer(1, 9)
const mask = integer(0, 511)
const count = integer(0)
const ms = amount(0)
const difficulty = oneOf<Difficulty>('easy', 'medium', 'hard', 'expert', 'master')
const theme = oneOf<ThemeId>(
  'pine',
  'paper',
  'clean',
  'sunset',
  'sea',
  'blossom',
  'night',
  'contrast',
)
const track = oneOf<Track>('standard', 'easy', 'week', 'month')
const technique = oneOf<TechniqueCode>(
  ...(Object.keys({
    FULL_HOUSE: 0,
    HIDDEN_SINGLE_BOX: 0,
    NAKED_SINGLE: 0,
    HIDDEN_SINGLE_LINE: 0,
    POINTING_PAIR: 0,
    BOX_LINE_REDUCTION: 0,
    NAKED_PAIR: 0,
    HIDDEN_PAIR: 0,
    NAKED_TRIPLE: 0,
    HIDDEN_TRIPLE: 0,
    NAKED_QUAD: 0,
    X_WING: 0,
    XY_WING: 0,
    SWORDFISH: 0,
    SIMPLE_COLORING: 0,
    CAGE_SUM: 0,
    CAGE_45: 0,
  } satisfies Record<TechniqueCode, 0>) as TechniqueCode[]),
)

const step = record<SolveStep>({
  technique,
  cells: list(cell, 81),
  digits: mask,
  units: list(integer(0, 28), 29),
  place: maybe(record<{ cell: number; digit: number }>({ cell, digit })),
  eliminations: list(record<Elimination>({ cell, mask }), 81),
})

const changes = list(
  record<CellChange>({
    cell,
    prevValue: integer(0, 9),
    nextValue: integer(0, 9),
    prevNotes: mask,
    nextNotes: mask,
  }),
  81,
)

const base = { seq: integer(1), at: ms }
type EventOf<K extends GameEvent['type']> = Extract<GameEvent, { type: K }>
const EVENTS: { [K in GameEvent['type']]: Check<EventOf<K>> } = {
  change: record<EventOf<'change'>>({
    ...base,
    type: oneOf('change'),
    kind: oneOf<ChangeKind>(
      'place',
      'erase',
      'note',
      'autoNotes',
      'hint',
      'fix',
      'sweep',
      'restore',
    ),
    changes,
    mistake: maybe(oneOf(true)),
    proof: maybe(step),
    proofs: maybe(list(step, 1000)),
  }),
  undo: record<EventOf<'undo'>>({ ...base, type: oneOf('undo') }),
  redo: record<EventOf<'redo'>>({ ...base, type: oneOf('redo') }),
  hint: record<EventOf<'hint'>>({
    ...base,
    type: oneOf('hint'),
    hintId: text,
    technique: maybe(technique),
  }),
  explain: record<EventOf<'explain'>>({ ...base, type: oneOf('explain'), cell, digit }),
  check: record<EventOf<'check'>>({ ...base, type: oneOf('check') }),
  checkpoint: record<EventOf<'checkpoint'>>({ ...base, type: oneOf('checkpoint'), name: text }),
  finish: record<EventOf<'finish'>>({ ...base, type: oneOf('finish'), localDate: day }),
}
const event: Check<GameEvent> = value => {
  const type = isObject(value) ? value.type : undefined
  if (typeof type !== 'string' || !Object.hasOwn(EVENTS, type)) throw new Invalid()
  return EVENTS[type as GameEvent['type']](value)
}

const variant: Check<VariantPayload> = value =>
  isObject(value) && value.kind === 'diagonal'
    ? { kind: 'diagonal' }
    : record<Extract<VariantPayload, { kind: 'killer' }>>({
        kind: oneOf('killer'),
        cages: list(
          record<Cage>({ id: count, sum: integer(1, 45), cells: list(cell, 9, 1) }),
          81,
          1,
        ),
      })(value)

const game = record<GameRecord>({
  id: text,
  activeSlot: maybe(text),
  status: oneOf<GameRecord['status']>('active', 'completed', 'abandoned'),
  revision: count,
  puzzleId: text,
  generatorVersion: text,
  seed: maybe(text),
  mode: oneOf<GameMode>(
    'classic',
    'daily',
    'weekly',
    'monthly',
    'trail',
    'custom',
    'diagonal',
    'killer',
  ),
  difficulty,
  dailyDate: maybe(day),
  track: maybe(track),
  technique: maybe(technique),
  trailStep: maybe(oneOf<TrailStep>('board1', 'board2', 'gate')),
  checked: maybe(oneOf(true)),
  givens: grid,
  variant: maybe(variant),
  rating: record<Rating>({
    version: oneOf('v1'),
    maxTier: oneOf<Tier>(1, 2, 3, 4, 5),
    knots: count,
    path: list(step, 1000),
  }),
  snapshot: record<Snapshot>({
    version: oneOf(1),
    values: grid,
    notes: list(mask, 81, 81),
    boardRevision: count,
    memo: flag,
    pin: orNull(integer(0, 9)),
    hint: maybe(
      orNull(record<NonNullable<Snapshot['hint']>>({ hintId: text, stage: oneOf(1, 2, 3) })),
    ),
  }),
  theme,
  startedAt: time,
  updatedAt: time,
  endedAt: maybe(time),
  result: maybe(
    record<GameResult>({
      ring: list(amount(-100, 100), 81),
      seals: record<Seals>({ noHint: flag, noMistake: flag, beatMyPace: orNull(flag) }),
      knots: list(
        record<Knot>({
          fromMs: ms,
          toMs: ms,
          cell,
          digit,
          assisted: flag,
          index: integer(0, 80),
        }),
        81,
      ),
    }),
  ),
  elapsedMs: ms,
  mistakes: count,
  hintsUsed: count,
  directReveals: count,
  usedNotes: flag,
})

const daily = record<DailyRecord>({
  date: day,
  track,
  completions: integer(1),
  bestMs: ms,
  bestPureMs: orNull(ms),
  onDay: flag,
  firstEndedAt: time,
})

const achievement = record<AchievementRecord>({
  code: oneOf<AchievementCode>(
    ...(Object.keys({
      FIRST_STEP: 0,
      PURE_MIND_HARD: 0,
      MENTAL_MATH: 0,
      SPEED_BREEZE: 0,
      WING_TAMER: 0,
      MASTER_SUMMIT: 0,
      DAILY_STREAK_7: 0,
      DAILY_MONTH_15: 0,
      TRAIL_HALF: 0,
      TRAIL_END: 0,
    } satisfies Record<AchievementCode, 0>) as AchievementCode[]),
  ),
  unlockedAt: time,
  gameId: maybe(text),
})

const station = record<TrailRecord>({
  technique,
  lesson: flag,
  boards: value => list(flag, 2, 2)(value) as [boolean, boolean],
  gate: flag,
  updatedAt: time,
})

const attempt = record<PracticeAttempt>({
  id: text,
  technique,
  drillId: text,
  firstTry: flag,
  assisted: flag,
  completedAt: time,
})

/** 이전 버전에서 저장한 설정에는 새 항목이 없을 수 있다. 빠진 값은 스토어가 기본값으로 채운다. */
const settings = record<Partial<PersistedSettings>>({
  playerName: maybe(matching<string>(v => typeof v === 'string' && v.length <= NAME_MAX)),
  theme: maybe(theme),
  showConflicts: maybe(flag),
  checkAnswers: maybe(flag),
  highlightSameDigit: maybe(flag),
  highlightPeers: maybe(flag),
  highlightNotes: maybe(flag),
  shadeBlocked: maybe(flag),
  autoClearNotes: maybe(flag),
  digitSize: maybe(oneOf<DigitSize>('small', 'normal', 'large')),
  largeNotes: maybe(flag),
  showTimer: maybe(flag),
  focusMode: maybe(flag),
  reduceMotion: maybe(flag),
  muted: maybe(flag),
  volume: maybe(amount(0, 1)),
  lastDifficulty: maybe(difficulty),
  pickForMe: maybe(flag),
  nightAsked: maybe(flag),
}) as Check<PersistedSettings>

/** 하루 열 판씩 5년을 풀어도 넘지 않는 크기 */
const MAX = {
  games: 20_000,
  events: 2_000_000,
  eventsOfGame: 50_000,
  dailies: 20_000,
  practice: 200_000,
}

const LABELS: Record<string, string> = {
  exportedAt: '내보낸 시각',
  games: '번째 판',
  dailies: '번째 도전 기록',
  achievements: '번째 업적',
  trail: '번째 숲길 기록',
  practice: '번째 연습 기록',
  settings: '설정',
}

/** 형식 검사에서 찾은 위치를 읽을 수 있는 말로 바꾼다. */
function placeOf([section, ...rest]: (string | number)[]): string {
  if (section === 'events') return `입력 기록 ${rest.join('.')}`
  const label = LABELS[section!] ?? String(section)
  const [first, ...inner] = rest
  if (typeof first !== 'number') return [label.replace('번째 ', ''), ...rest].join(' ')
  return `${first + 1}${label}${inner.length ? ` ${inner.join('.')}` : ''}`
}

const eventsByGame: Check<Record<string, GameEvent[]>> = value => {
  if (!isObject(value)) throw new Invalid()
  const entries = Object.entries(value)
  if (entries.length > MAX.games) throw new BackupError(TOO_LARGE)
  let total = 0
  for (const [, events] of entries) total += Array.isArray(events) ? events.length : 0
  if (total > MAX.events) throw new BackupError(TOO_LARGE)
  const check = list(event, MAX.eventsOfGame)
  return Object.fromEntries(entries.map(([id, events]) => [id, inside(id, () => check(events))]))
}

const bundleOf = record<Contents & { exportedAt: string }>({
  exportedAt: time,
  games: list(game, MAX.games),
  events: eventsByGame,
  dailies: list(daily, MAX.dailies),
  achievements: list(achievement, 100),
  trail: list(station, 100),
  practice: list(attempt, MAX.practice),
  settings: orNull(settings),
})

/* ---------- 내용 검사 ---------- */

const unique = (keys: readonly string[], what: string): void => {
  if (new Set(keys).size !== keys.length) throw new BackupError(`${what} 두 번 들어 있습니다.`)
}

/** 도전의 날짜와 트랙이 모드에 맞고, 날짜가 그 기간의 첫날이다. */
const isPeriod = ({ mode, dailyDate: date, track }: GameRecord): boolean =>
  !!date && !!track && challengeMode(track) === mode && periodStart(date, track) === date

/** 판의 상태와 모드에 맞는 항목이 있는지 확인한다. */
function hasRequiredFields(g: GameRecord): boolean {
  const active = g.status === 'active'
  return (
    active === (g.activeSlot !== undefined) &&
    active === (g.endedAt === undefined) &&
    (g.status === 'completed') === (g.result !== undefined) &&
    (!isChallenge(g.mode) || isPeriod(g)) &&
    (g.mode !== 'trail' || (g.technique !== undefined && g.trailStep !== undefined)) &&
    (g.mode !== 'diagonal' || g.variant?.kind === 'diagonal') &&
    (g.mode !== 'killer' || g.variant?.kind === 'killer') &&
    g.directReveals <= g.hintsUsed
  )
}

/** 저장한 판을 다시 열 수 있는지 확인한다. 유일해는 같은 문제를 한 번만 푼다. */
function checkGame(
  g: GameRecord,
  events: readonly GameEvent[],
  solvable: Map<string, boolean>,
): void {
  const fail = (reason: string): never => {
    throw new BackupError(`${localDateOf(g.startedAt)}에 시작한 판: ${reason}`)
  }
  if (!hasRequiredFields(g)) fail('판의 상태와 저장된 항목이 서로 맞지 않습니다.')
  const givens = parseGrid(g.givens)!
  const saved = parseGrid(g.snapshot.values)!
  if (givens.some((given, i) => given && given !== saved[i])) {
    fail('처음부터 있던 숫자가 바뀌어 있습니다.')
  }
  const cages = g.variant?.kind === 'killer' ? g.variant.cages.flatMap(cage => cage.cells) : []
  if (new Set(cages).size !== cages.length) fail('케이지가 서로 겹칩니다.')

  if (events.some((one, i) => one.seq !== i + 1)) fail('입력 기록의 순서가 이어지지 않습니다.')
  if (events.some(one => one.type === 'change' && one.changes.some(c => givens[c.cell]))) {
    fail('처음부터 있던 숫자를 바꾼 입력 기록이 있습니다.')
  }
  let same = false
  try {
    const board = replayEvents(givens, events)
    same =
      formatGrid(board.values) === g.snapshot.values &&
      board.notes.every((notes, i) => notes === g.snapshot.notes[i])
  } catch {
    // 되돌릴 동작이 없는데 되돌린 기록
  }
  if (!same) fail('입력 기록을 다시 실행한 결과가 저장된 보드와 다릅니다.')

  const rules = rulesFor(g.variant)
  const key = JSON.stringify([g.givens, g.variant])
  if (!solvable.has(key)) {
    solvable.set(key, solveExact(givens, undefined, rules).status === 'unique')
  }
  if (!solvable.get(key)) fail('답이 하나로 정해지는 문제가 아닙니다.')
  if (g.status === 'completed' && !isSolved(givens, saved, rules)) {
    fail('완주한 판인데 보드가 완성되어 있지 않습니다.')
  }
}

function checkContents({ games, events, dailies, achievements, trail, practice }: Contents): void {
  unique(games.map(g => g.id), '같은 판이')
  unique(dailies.map(dailyKey), '같은 기간의 도전 기록이')
  unique(achievements.map(a => a.code), '같은 업적이')
  unique(trail.map(t => t.technique), '같은 숲길 정거장이')
  unique(practice.map(p => p.id), '같은 연습 기록이')
  const slots = games.flatMap(g => (g.status === 'active' && g.activeSlot ? [g.activeSlot] : []))
  unique(slots, '진행 중인 판이 같은 자리에')

  const ids = new Set(games.map(g => g.id))
  const missing =
    Object.keys(events).some(id => !ids.has(id)) ||
    achievements.some(a => a.gameId !== undefined && !ids.has(a.gameId))
  if (missing) throw new BackupError('백업에 없는 판을 가리키는 기록이 있습니다.')
  const played = new Set(
    games
      .filter(g => isChallenge(g.mode) && g.status === 'completed')
      .map(g => dailyKey({ date: g.dailyDate, track: g.track })),
  )
  if (dailies.some(d => !played.has(dailyKey(d)))) {
    throw new BackupError('완주한 판이 없는 도전 기록이 있습니다.')
  }

  const solvable = new Map<string, boolean>()
  for (const g of games) {
    if (!Object.hasOwn(events, g.id)) {
      throw new BackupError(`${localDateOf(g.startedAt)}에 시작한 판의 입력 기록이 없습니다.`)
    }
    checkGame(g, events[g.id]!, solvable)
  }
}

/** 백업을 저장해도 되는지 모두 확인하고, 아는 항목만 담은 새 값을 돌려준다. docs/06 3장 6번. */
export function checkBackup(bundle: unknown): Contents {
  if (!isObject(bundle) || bundle.app !== 'sonamu-sudoku') {
    throw new BackupError('소나무 스도쿠의 백업 파일이 아닙니다.')
  }
  const version = bundle.schemaVersion
  if (typeof version === 'number' && version > 1) {
    throw new BackupError(
      '더 새로운 버전의 앱에서 만든 백업입니다. 앱을 업데이트한 뒤 다시 가져와 주세요.',
    )
  }
  if (version !== 1) throw new BackupError('지원하지 않는 버전의 백업입니다.')
  let contents: Contents
  try {
    contents = bundleOf(bundle)
  } catch (error) {
    if (!(error instanceof Invalid)) throw error
    throw new BackupError(`백업에 형식이 맞지 않는 값이 있습니다(${placeOf(error.path)}).`)
  }
  checkContents(contents)
  return contents
}
