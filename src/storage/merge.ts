import { type Contents, makeBackup } from './backup.ts'
import { conesOf } from './growth.ts'
import { abandon, completionWrites, type RecordWrites, sameData } from './repository.ts'
import { byEnd, compareText } from './stats.ts'
import type {
  AchievementRecord,
  DailyRecord,
  GameRecord,
  PracticeAttempt,
  Session,
  SudokuBackupBundleV1,
  TrailRecord,
} from './types.ts'

/*
 * 두 곳에서 따로 푼 기록을 합친다. 두 묶음 모두 checkBackup을 통과한 것이어야 한다.
 * 여러 번 합쳐도, 어느 쪽에서 합쳐도 같은 기록이 되도록 합친 시각이나 순서를 기록에 남기지 않는다.
 */

/** 키가 같은 것은 join으로 하나만 남긴다. */
function mergeBy<T>(
  present: readonly T[],
  incoming: readonly T[],
  key: (item: T) => string,
  join: (present: T, incoming: T) => T,
): Map<string, T> {
  const merged = new Map(present.map(item => [key(item), item]))
  for (const item of incoming) {
    const before = merged.get(key(item))
    merged.set(key(item), before ? join(before, item) : item)
  }
  return merged
}

/** 나중에 저장한 판부터 */
const byRecent = (a: GameRecord, b: GameRecord): number =>
  compareText(b.updatedAt, a.updatedAt) || b.revision - a.revision

const isCompleted = ({ status }: GameRecord): number => Number(status === 'completed')
const isActive = ({ status }: GameRecord): number => Number(status === 'active')

/** 같은 판의 두 기록에서 남길 것부터 */
function byKeep(a: GameRecord, b: GameRecord): number {
  if (a.status !== 'completed' || b.status !== 'completed') {
    return (
      isCompleted(b) - isCompleted(a) ||
      // 시각으로 고르면 옛 상태에서 한 수만 두어도 다른 곳에서 더 푼 것이 사라진다. 되돌리기도 진행으로 센다.
      b.snapshot.boardRevision - a.snapshot.boardRevision ||
      isActive(a) - isActive(b) ||
      byRecent(a, b)
    )
  }
  // 풀던 판을 옮겨 두 곳에서 따로 완주했다. 합친 뒤에 칭호가 내려가지 않게 솔방울이 많은 쪽을 남긴다.
  return conesOf(b) - conesOf(a) || compareText(a.endedAt!, b.endedAt!) || byRecent(a, b)
}

const sessionsOf = ({ games, events }: Contents): Session[] =>
  games.map(game => ({ game, events: events[game.id]! }))

/** 판을 합치고, 같은 자리에서 진행 중인 판은 나중에 푼 것만 진행 중으로 남긴다. */
function mergeSessions(
  present: Contents,
  incoming: Contents,
): { sessions: Session[]; dropped: string[] } {
  const merged = mergeBy(
    sessionsOf(present),
    sessionsOf(incoming),
    ({ game }) => game.id,
    (mine, theirs) => (byKeep(mine.game, theirs.game) <= 0 ? mine : theirs),
  )
  const active = [...merged.values()]
    .filter(({ game }) => game.status === 'active')
    .sort((a, b) => byRecent(a.game, b.game) || compareText(a.game.id, b.game.id))
  const taken = new Set<string>()
  const dropped: string[] = []
  for (const { game, events } of active) {
    if (taken.has(game.activeSlot!)) {
      merged.set(game.id, { game: abandon(game, game.updatedAt), events })
      dropped.push(game.id)
    }
    taken.add(game.activeSlot!)
  }
  return { sessions: [...merged.values()], dropped }
}

const joinTrail = (a: TrailRecord, b: TrailRecord): TrailRecord => ({
  technique: a.technique,
  lesson: a.lesson || b.lesson,
  boards: [a.boards[0] || b.boards[0], a.boards[1] || b.boards[1]],
  gate: a.gate || b.gate,
  updatedAt: a.updatedAt > b.updatedAt ? a.updatedAt : b.updatedAt,
})

const monthOf = (date: string): number => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7))

/**
 * 완주한 순서대로 다시 반영해 도전 기록과 새로 충족한 업적을 구한다.
 * 숲길도 빈 상태에서 다시 쌓아야 관문 업적이 실제로 마지막 관문을 지난 판에 붙는다.
 */
function replay(
  sessions: readonly Session[],
  unlocked: readonly AchievementRecord[],
): { dailies: DailyRecord[]; achievements: AchievementRecord[] } {
  const achievements = [...unlocked]
  const trail = new Map<string, TrailRecord>()
  const months = new Map<number, Map<string, DailyRecord>>()
  const inMonth = (month: number): DailyRecord[] => [...(months.get(month)?.values() ?? [])]

  const completed = sessions
    .filter(({ game }) => game.status === 'completed')
    .sort((a, b) => byEnd(a.game, b.game))
  for (const { game, events } of completed) {
    const month = game.dailyDate ? monthOf(game.dailyDate) : 0
    const writes = completionWrites(game, events, {
      // 7일 연속과 한 달 15일은 앞뒤 한 달만 보면 안다. 판마다 전체를 훑으면 기록이 쌓일수록 느려진다.
      dailies: [month - 1, month, month + 1].flatMap(inMonth),
      trail: [...trail.values()],
      achievements,
    })
    for (const record of writes.dailies) {
      const records = months.get(month) ?? new Map<string, DailyRecord>()
      months.set(month, records.set(`${record.date} ${record.track}`, record))
    }
    for (const record of writes.trail) trail.set(record.technique, record)
    achievements.push(...writes.achievements)
  }
  return { dailies: [...months.values()].flatMap(records => [...records.values()]), achievements }
}

export interface MergePreview {
  /** 합친 뒤 완주한 판의 수 */
  completed: number
  /** 양쪽에서 같은 자리에 진행 중이라 그만둔 판이 되는 수 */
  dropped: number
}

/** 합치기 전에 화면에서 알려 줄 것 */
export function previewMerge(present: Contents, incoming: Contents): MergePreview {
  const { sessions, dropped } = mergeSessions(present, incoming)
  return { completed: sessions.filter(({ game }) => game.status === 'completed').length, dropped: dropped.length }
}

function mergeContents(present: Contents, incoming: Contents): Contents {
  const { sessions } = mergeSessions(present, incoming)
  const unlocked = mergeBy(
    present.achievements,
    incoming.achievements,
    ({ code }) => code,
    (mine, theirs) => (mine.unlockedAt <= theirs.unlockedAt ? mine : theirs),
  )
  const trail = mergeBy(present.trail, incoming.trail, ({ technique }) => technique, joinTrail)
  const practice = mergeBy<PracticeAttempt>(
    present.practice,
    incoming.practice,
    ({ id }) => id,
    (mine, theirs) => (mine.completedAt >= theirs.completedAt ? mine : theirs),
  )
  return {
    games: sessions.map(({ game }) => game),
    events: Object.fromEntries(sessions.map(({ game, events }) => [game.id, events])),
    ...replay(sessions, [...unlocked.values()]),
    trail: [...trail.values()],
    practice: [...practice.values()],
    settings: present.settings ?? incoming.settings,
  }
}

export const mergeBackups = (
  present: Contents,
  incoming: Contents,
  now: string,
): SudokuBackupBundleV1 => makeBackup(mergeContents(present, incoming), now)

export interface MergeWrites extends RecordWrites {
  /** 풀던 판이었는데 같은 자리의 다른 판에 밀려 그만둔 판이 된 것의 수 */
  dropped: number
}

/**
 * 가져온 기록을 합칠 때 새로 써야 할 것만 구한다. 설정은 쓰지 않는다.
 * openId는 지금 화면에 열어 둔 판이다. 합치면 이 판이 그만둔 판이 되는 때에는 'waiting'을 돌려준다.
 */
export function mergeWrites(
  present: Contents,
  incoming: Contents,
  openId: string | null,
): MergeWrites | 'waiting' {
  const merged = mergeContents(present, incoming)
  const before = new Map(present.games.map(game => [game.id, game]))
  // 그대로 남긴 판은 읽은 객체 그대로다.
  const changed = merged.games.filter(game => before.get(game.id) !== game)
  const dropped = changed.filter(
    ({ id, status }) => status === 'abandoned' && before.get(id)?.status === 'active',
  )
  if (dropped.some(({ id }) => id === openId)) return 'waiting'

  const news = <T>(after: readonly T[], old: readonly T[], key: (item: T) => string): T[] => {
    const known = new Map(old.map(item => [key(item), item]))
    return after.filter(item => !sameData(known.get(key(item)), item))
  }
  return {
    sessions: changed.map(game => ({ game, events: merged.events[game.id]! })),
    dailies: news(merged.dailies, present.dailies, ({ date, track }) => `${date} ${track}`),
    achievements: news(merged.achievements, present.achievements, ({ code }) => code),
    trail: news(merged.trail, present.trail, ({ technique }) => technique),
    practice: news(merged.practice, present.practice, ({ id }) => id),
    dropped: dropped.length,
  }
}
