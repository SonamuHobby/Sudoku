import { describe, expect, it } from 'vitest'
import { parseGrid } from '../../src/engine/board.ts'
import type { TechniqueCode } from '../../src/engine/types.ts'
import { type GameEvent, planNotes, replayEvents } from '../../src/state/gameModel.ts'
import { checkBackup, type Contents } from '../../src/storage/backup.ts'
import { mergeBackups, mergeWrites, previewMerge } from '../../src/storage/merge.ts'
import { MemoryRepository } from '../../src/storage/repository.ts'
import { localDateOf } from '../../src/storage/stats.ts'
import type {
  GameRecord,
  NewGame,
  PracticeAttempt,
  Progress,
  SessionChange,
  SudokuBackupBundleV1,
  Track,
} from '../../src/storage/types.ts'
import { realGame, RESULT, SETTINGS, solving, turn } from '../contract/repositoryContract.ts'

/** 현지 시각. 어느 시간대에서 돌려도 날짜가 같다 */
const at = (day: number, hour = 12, minute = 0): string =>
  new Date(2026, 11, day, hour, minute).toISOString()
const NOW = at(31, 23)

const daily = (day: number, track: Track = 'standard'): Partial<NewGame> => ({
  mode: 'daily',
  dailyDate: localDateOf(at(day)),
  track,
})
const gate = (technique: TechniqueCode): Partial<NewGame> => ({
  mode: 'trail',
  technique,
  trailStep: 'gate',
})

interface Play {
  id: string
  game?: Partial<NewGame>
  /** 완주한 시각 */
  end: string
  progress?: Partial<Progress>
}

async function finish(repository: MemoryRepository, { id, game, end, progress }: Play) {
  const started = realGame(id, { startedAt: end, ...game })
  await repository.startGame(started)
  await repository.finishGame(solving(started, end, localDateOf(end), progress), RESULT)
}

/** 진행 중인 판에 메모를 count칸 쓴 저장 */
function noting(
  game: NewGame,
  count: number,
  updatedAt: string,
  more: Partial<SessionChange> = {},
): SessionChange {
  const givens = parseGrid(game.givens)!
  const blanks = givens.flatMap((given, cell) => (given ? [] : [cell]))
  const events: GameEvent[] = []
  for (const cell of blanks.slice(0, count)) {
    const changes = planNotes(replayEvents(givens, events), [cell], 5)
    events.push({ seq: events.length + 1, at: 0, type: 'change', kind: 'note', changes })
  }
  const { notes, revision } = replayEvents(givens, events)
  const snapshot = { ...game.snapshot, notes, boardRevision: revision }
  return { ...turn(game.id, 0), snapshot, events, updatedAt, ...more }
}

/** 새 저장소에서 work를 한 뒤의 백업. from이 있으면 그 백업을 가져와 이어 간다 */
async function backupOf(
  work: (repository: MemoryRepository) => Promise<unknown>,
  from?: SudokuBackupBundleV1,
): Promise<SudokuBackupBundleV1> {
  const repository = new MemoryRepository()
  if (from) await repository.importBackupBundle(structuredClone(from))
  await work(repository)
  return repository.exportBackupBundle(NOW)
}
const played = (...plays: Play[]): Promise<SudokuBackupBundleV1> =>
  backupOf(async repository => {
    for (const play of plays) await finish(repository, play)
  })

/** 합친 묶음은 언제나 가져올 수 있어야 하고, 합치기 전의 묶음은 그대로여야 한다. */
function merge(present: SudokuBackupBundleV1, incoming: SudokuBackupBundleV1) {
  const before = structuredClone([present, incoming])
  const merged = mergeBackups(present, incoming, NOW)
  expect([present, incoming]).toEqual(before)
  expect(checkBackup(merged)).toEqual({ ...merged, app: undefined, schemaVersion: undefined })
  return merged
}
const gameOf = ({ games }: SudokuBackupBundleV1, id: string): GameRecord =>
  games.find(game => game.id === id)!
const statuses = ({ games }: SudokuBackupBundleV1): string[] =>
  games.map(({ id, status }) => `${id} ${status}`)
const unlockedOf = ({ achievements }: SudokuBackupBundleV1, code: string) =>
  achievements.find(record => record.code === code)

describe('TC-UNIT-22 기록 합치기: 판', () => {
  it('두 곳에서 완주한 판이 모두 남고 내보낸 시각은 합친 시각이다', async () => {
    const mine = await played({ id: 'a', end: at(1) }, { id: 'b', end: at(2) })
    const theirs = await played({ id: 'c', end: at(3) })
    const merged = mergeBackups(mine, theirs, at(9))
    expect(statuses(merged)).toEqual(['a completed', 'b completed', 'c completed'])
    expect(merged.exportedAt).toBe(at(9))
    expect(Object.keys(merged.events).sort()).toEqual(['a', 'b', 'c'])
    expect(previewMerge(mine, theirs)).toEqual({ completed: 3, dropped: 0 })
  })

  it('빈 기록과 합쳐도 그대로다', async () => {
    const mine = await played({ id: 'a', game: daily(1), end: at(1) })
    const empty = await backupOf(async () => {})
    expect(merge(mine, empty)).toEqual(mine)
    expect(merge(empty, mine)).toEqual(mine)
    expect(merge(empty, empty)).toEqual(empty)
  })

  it('같은 판은 완주, 그만둠, 진행 중 순으로 앞선 쪽을 그 입력 기록과 함께 남긴다', async () => {
    const game = realGame('x', { startedAt: at(1) })
    const start = await backupOf(repository => repository.startGame(game))
    // 상태가 앞선 쪽을 더 일찍 저장해, 시각으로 고르지 않는지 본다.
    const done = await backupOf(
      repository => repository.finishGame(solving(game, at(2), '2026-12-02'), RESULT),
      start,
    )
    const left = await backupOf(
      repository => repository.finishGame(noting(game, 2, at(3)), 'abandoned'),
      start,
    )
    const active = await backupOf(repository => repository.saveTurn(noting(game, 1, at(4))), start)
    for (const [first, second] of [
      [done, left],
      [done, active],
      [left, active],
    ] as const) {
      for (const merged of [merge(first, second), merge(second, first)]) {
        expect(merged.games).toEqual(first.games)
        expect(merged.events).toEqual(first.events)
      }
    }
  })

  it('둘 다 끝나지 않은 같은 판은 더 많이 진행한 쪽, 같으면 나중에 저장한 쪽, 그다음은 저장 버전이 큰 쪽', async () => {
    const game = realGame('x', { startedAt: at(1) })
    const start = await backupOf(repository => repository.startGame(game))
    for (const end of ['active', 'abandoned'] as const) {
      const saved = (count: number, updatedAt: string, revision: number) =>
        backupOf(async repository => {
          const change = noting(game, count, updatedAt, { revision })
          if (end === 'active') await repository.saveTurn(change)
          else await repository.finishGame(change, end)
        }, start)
      const far = await saved(3, at(2), 2)
      const [early, late, last] = [await saved(1, at(3), 9), await saved(1, at(4), 2), await saved(1, at(4), 5)]
      // 옛 상태에서 나중에 한 수를 두었어도 더 푼 쪽이 남는다.
      for (const [less, more] of [[last, far], [early, late], [late, last]] as const) {
        expect(merge(less, more).games).toEqual(more.games)
        expect(merge(more, less).games).toEqual(more.games)
        expect(merge(less, more).events).toEqual(more.events)
      }
    }
  })

  it('옮긴 판을 두 곳에서 따로 완주했으면 솔방울이 많은 쪽, 같으면 먼저 완주한 쪽을 남긴다', async () => {
    const game = realGame('x', { ...daily(1), startedAt: at(1, 9) })
    const start = await backupOf(repository => repository.startGame(game))
    const done = (end: string, progress: Partial<Progress>) =>
      backupOf(
        repository => repository.finishGame(solving(game, end, localDateOf(end), progress), RESULT),
        start,
      )
    const helped = await done(at(1), { hintsUsed: 1, elapsedMs: 100 })
    const pure = await done(at(2), { elapsedMs: 900 })
    const later = await done(at(3), { elapsedMs: 200 })
    for (const [first, second] of [
      [pure, helped],
      [pure, later],
    ] as const) {
      for (const merged of [merge(first, second), merge(second, first)]) {
        expect(merged.games).toEqual(first.games)
        // 도전 기록도 남긴 판만으로 센다.
        expect(merged.dailies).toMatchObject([{ completions: 1, bestMs: 900, bestPureMs: 900 }])
      }
    }
  })

  it('같은 자리에서 진행 중인 판은 나중에 푼 것만 남고, 다른 판은 마지막으로 푼 시각에 그만둔 판이 된다', async () => {
    const start = (id: string, updatedAt: string, more: Partial<NewGame> = {}) =>
      async (repository: MemoryRepository) => {
        const game = realGame(id, { startedAt: at(1), ...more })
        await repository.startGame(game)
        await repository.saveTurn(noting(game, 1, updatedAt))
      }
    const mine = await backupOf(async repository => {
      await start('a', at(2))(repository)
      await start('b', at(6), daily(6))(repository)
      await start('c', at(5), { mode: 'custom' })(repository)
    })
    const theirs = await backupOf(async repository => {
      await start('d', at(3))(repository)
      await start('e', at(6), daily(6, 'easy'))(repository)
      await start('f', at(4), { mode: 'custom' })(repository)
    })
    const left = ['a abandoned', 'b active', 'c active', 'd active', 'e active', 'f abandoned']
    for (const [first, second] of [[mine, theirs], [theirs, mine]] as const) {
      const merged = merge(first, second)
      expect(statuses(merged)).toEqual(left)
      expect(gameOf(merged, 'a')).toMatchObject({ endedAt: at(2), updatedAt: at(2) })
      expect(gameOf(merged, 'a')).not.toHaveProperty('activeSlot')
      expect(merged.events.a).toEqual(mine.events.a)
      expect(previewMerge(first, second)).toEqual({ completed: 0, dropped: 2 })
      // 이미 그만둔 판은 다시 세지 않는다.
      expect(previewMerge(merged, second)).toEqual({ completed: 0, dropped: 0 })
    }
  })

  it('한쪽에서 이미 끝난 판은 자리를 다투지 않는다', async () => {
    const game = realGame('a', { startedAt: at(1) })
    const start = await backupOf(repository => repository.startGame(game))
    const next = await backupOf(async repository => {
      await repository.finishGame(solving(game, at(2), '2026-12-02'), RESULT)
      await repository.startGame(realGame('b', { startedAt: at(2), updatedAt: at(2) }))
    }, start)
    const newer = await backupOf(repository => repository.saveTurn(noting(game, 1, at(3))), start)
    expect(statuses(merge(newer, next))).toEqual(['a completed', 'b active'])
    expect(previewMerge(newer, next)).toEqual({ completed: 1, dropped: 0 })
  })
})

describe('TC-UNIT-22 기록 합치기: 도전, 숲길, 업적, 설정', () => {
  it('도전 기록은 더하지 않고 합친 판으로 다시 세어, 같은 판을 두 번 세지 않는다', async () => {
    const shared = await played({ id: 'a', game: daily(1), end: at(1), progress: { elapsedMs: 700 } })
    const mine = await backupOf(
      repository =>
        finish(repository, {
          id: 'b',
          game: daily(1),
          end: at(3),
          progress: { elapsedMs: 300, hintsUsed: 1 },
        }),
      shared,
    )
    const theirs = await backupOf(async repository => {
      await finish(repository, { id: 'c', game: daily(1), end: at(2), progress: { elapsedMs: 500 } })
      await finish(repository, { id: 'd', game: daily(2), end: at(4) })
    }, shared)
    expect(merge(mine, theirs).dailies).toEqual([
      {
        date: '2026-12-01',
        track: 'standard',
        completions: 3,
        bestMs: 300,
        bestPureMs: 500,
        onDay: true,
        firstEndedAt: at(1),
      },
      {
        date: '2026-12-02',
        track: 'standard',
        completions: 1,
        bestMs: 1000,
        bestPureMs: 1000,
        onDay: false,
        firstEndedAt: at(4),
      },
    ])
  })

  it('숲길은 한쪽이라도 한 것을 모두 남기고, 연습은 같은 시도를 한 번만 남긴다', async () => {
    const attempt = (id: string): PracticeAttempt => ({
      id,
      technique: 'X_WING',
      drillId: 'd1',
      firstTry: true,
      assisted: false,
      completedAt: at(1),
    })
    const step = (trailStep: 'board1' | 'board2'): Partial<NewGame> => ({
      ...gate('X_WING'),
      trailStep,
    })
    const mine = await backupOf(async repository => {
      await repository.completeLesson('X_WING', at(1))
      await finish(repository, { id: 'a', game: step('board1'), end: at(5) })
      for (const id of ['p1', 'p2']) await repository.recordPractice(attempt(id))
    })
    const theirs = await backupOf(async repository => {
      await finish(repository, { id: 'b', game: step('board2'), end: at(2) })
      await finish(repository, { id: 'c', game: gate('X_WING'), end: at(3) })
      await repository.completeLesson('NAKED_PAIR', at(4))
      for (const id of ['p2', 'p3']) await repository.recordPractice(attempt(id))
    })
    const merged = merge(mine, theirs)
    expect(merged.trail).toEqual([
      {
        technique: 'NAKED_PAIR',
        lesson: true,
        boards: [false, false],
        gate: false,
        updatedAt: at(4),
      },
      { technique: 'X_WING', lesson: true, boards: [true, true], gate: true, updatedAt: at(5) },
    ])
    expect(merged.practice.map(({ id }) => id)).toEqual(['p1', 'p2', 'p3'])
  })

  it('업적은 먼저 얻은 쪽을 남긴다', async () => {
    const mine = await played({ id: 'a', end: at(5) })
    const theirs = await played({ id: 'b', end: at(2) })
    for (const merged of [merge(mine, theirs), merge(theirs, mine)]) {
      expect(unlockedOf(merged, 'FIRST_STEP')).toEqual({
        code: 'FIRST_STEP',
        unlockedAt: at(2),
        gameId: 'b',
      })
    }
  })

  it('나누어 푼 7일 연속과 한 달 15일을 합치면 그 조건을 채운 판으로 업적을 얻는다', async () => {
    // 12월 28일부터 다음 해 1월 11일까지. 달이 바뀌어도 연속으로 센다.
    const days = Array.from({ length: 15 }, (_, i) => 28 + i)
    const half = (odd: number) =>
      played(
        ...days
          .filter(day => day % 2 === odd)
          .map(day => ({ id: `d${day}`, game: daily(day), end: at(day) })),
      )
    const merged = merge(await half(0), await half(1))
    expect(unlockedOf(merged, 'DAILY_STREAK_7')).toMatchObject({ unlockedAt: at(34), gameId: 'd34' })
    expect(unlockedOf(merged, 'DAILY_MONTH_15')).toBeUndefined()

    const month = Array.from({ length: 15 }, (_, i) => i + 1)
    const [first, second] = [month.slice(0, 5), month.slice(5)].map(part =>
      played(...part.map(day => ({ id: `m${day}`, game: daily(day), end: at(day) }))),
    )
    const full = merge(await first!, await second!)
    expect(unlockedOf(full, 'DAILY_MONTH_15')).toMatchObject({ unlockedAt: at(15), gameId: 'm15' })
  })

  it('나누어 통과한 관문이 여섯 곳이 되면 여섯 번째 관문을 지난 판으로 업적을 얻는다', async () => {
    const stations: TechniqueCode[] = [
      'HIDDEN_SINGLE_LINE',
      'POINTING_PAIR',
      'BOX_LINE_REDUCTION',
      'NAKED_PAIR',
      'HIDDEN_PAIR',
      'NAKED_TRIPLE',
    ]
    const plays = stations.map((code, i) => ({ id: `g${i}`, game: gate(code), end: at(i + 1) }))
    const mine = await played(...plays.slice(0, 2))
    const theirs = await played(...plays.slice(2))
    expect(unlockedOf(merge(mine, theirs), 'TRAIL_HALF')).toMatchObject({
      unlockedAt: at(6),
      gameId: 'g5',
    })
  })

  it('설정은 지금 것을 쓰고, 지금 설정이 없으면 가져온 것을 쓴다', async () => {
    const mine = await backupOf(repository => repository.saveSettings(SETTINGS))
    const theirs = await backupOf(repository =>
      repository.saveSettings({ ...SETTINGS, playerName: '다른 이름', theme: 'paper' }),
    )
    const none = await backupOf(async () => {})
    expect(merge(mine, theirs).settings).toEqual(SETTINGS)
    expect(merge(none, theirs).settings).toEqual(theirs.settings)
    expect(merge(mine, none).settings).toEqual(SETTINGS)
  })
})

describe('TC-UNIT-22 기록 합치기: 성질', () => {
  /** 두 PC에서 번갈아 푼 기록. 넷째 판까지는 한 PC에서 풀고 백업으로 옮긴 다음 갈라졌다 */
  const plays: Play[] = Array.from({ length: 12 }, (_, i) => {
    const kinds: Partial<NewGame>[] = [
      daily(i + 1),
      gate(i % 2 ? 'X_WING' : 'NAKED_PAIR'),
      { difficulty: 'hard' },
      daily(3, 'easy'),
    ]
    return {
      id: `g${String(i).padStart(2, '0')}`,
      game: kinds[i % 4],
      end: at(i + 1),
      progress: { hintsUsed: i % 3 ? 0 : 1, elapsedMs: 5000 - i * 100, usedNotes: i % 5 === 0 },
    }
  })
  async function twoPlaces() {
    const moved = realGame('moved', { mode: 'custom', startedAt: at(4) })
    const shared = await backupOf(async repository => {
      for (const play of plays.slice(0, 4)) await finish(repository, play)
      await repository.startGame(moved)
    })
    const rest = (odd: number) => plays.filter((_, i) => i >= 4 && i % 2 === odd)
    const mine = await backupOf(async repository => {
      for (const play of rest(0)) await finish(repository, play)
      const fresh = { mode: 'custom', startedAt: at(20), updatedAt: at(20) } as const
      await repository.startGame(realGame('new', fresh), 'moved')
      await repository.startGame(realGame('mine', { startedAt: at(21), updatedAt: at(21) }))
      await repository.completeLesson('SWORDFISH', at(21))
      await repository.saveSettings(SETTINGS)
    }, shared)
    const theirs = await backupOf(async repository => {
      for (const play of rest(1)) await finish(repository, play)
      await repository.saveTurn(noting(moved, 2, at(22)))
      await repository.startGame(realGame('theirs', { startedAt: at(22), updatedAt: at(22) }))
      await repository.completeLesson('X_WING', at(22))
      await repository.saveSettings({ ...SETTINGS, playerName: '바다' })
    }, shared)
    return { mine, theirs }
  }

  it('여러 번 합쳐도 결과가 같다', async () => {
    const { mine, theirs } = await twoPlaces()
    expect(previewMerge(mine, theirs)).toEqual({ completed: 12, dropped: 2 })
    const once = merge(mine, theirs)
    expect(statuses(once).filter(text => !text.endsWith('completed'))).toEqual([
      'mine abandoned',
      // 한쪽에서 그만두었어도 다른 쪽에서 더 풀었으면 이어 간다.
      'moved active',
      'new abandoned',
      'theirs active',
    ])
    expect(merge(once, theirs)).toEqual(once)
    expect(merge(once, mine)).toEqual(once)
    expect(merge(once, once)).toEqual(once)
    expect(merge(mine, mine)).toEqual(mine)
    expect(previewMerge(once, theirs)).toEqual({ completed: 12, dropped: 0 })
  })

  it('어느 쪽에서 합쳐도 설정 말고는 같다', async () => {
    const { mine, theirs } = await twoPlaces()
    const [a, b] = [merge(mine, theirs), merge(theirs, mine)]
    expect({ ...a, settings: null }).toEqual({ ...b, settings: null })
    expect([a.settings?.playerName, b.settings?.playerName]).toEqual(['솔이', '바다'])
    // 합친 것을 서로 주고받아도 그대로다.
    expect({ ...merge(b, a), settings: null }).toEqual({ ...a, settings: null })
  })

  it('나누어 푼 기록을 합치면 처음부터 한 곳에서 다 푼 것과 같다', async () => {
    const mine = await played(...plays.filter((_, i) => i % 3 === 0))
    const theirs = await played(...plays.filter((_, i) => i % 3 !== 0))
    expect(merge(mine, theirs)).toEqual(await played(...plays))
  })

  it('저장소에서 바뀐 것만 써도 통째로 합친 것과 같고, 두 번째에는 쓸 것이 없다', async () => {
    const { mine, theirs } = await twoPlaces()
    const repository = new MemoryRepository()
    await repository.importBackupBundle(structuredClone(mine))
    const written: unknown[] = []
    for (let round = 0; round < 2; round++) {
      await repository.rewrite(present => {
        const writes = mergeWrites(present, theirs, null)
        if (writes === 'waiting') throw new Error('열어 둔 판이 없는데 미루었습니다')
        written.push(writes)
        return writes
      })
      expect(await repository.exportBackupBundle(NOW)).toEqual(merge(mine, theirs))
    }
    expect(written[0]).toMatchObject({ dropped: 2 })
    expect(written[1]).toEqual({
      sessions: [],
      dailies: [],
      achievements: [],
      trail: [],
      practice: [],
      dropped: 0,
    })
  })

  it('열어 둔 판이 밀려나게 되면 미루고, 다른 판이 밀려나는 것은 미루지 않는다', async () => {
    const { mine, theirs } = await twoPlaces()
    expect(mergeWrites(mine, theirs, 'mine')).toBe('waiting')
    expect(mergeWrites(mine, theirs, 'new')).toBe('waiting')
    expect(mergeWrites(theirs, mine, 'theirs')).toMatchObject({ dropped: 0 })
  })

  it('완주한 판이 많아도 판 수에 비례한 시간에 합친다', () => {
    // 사흘에 한 번 풀어 연속 업적을 끝까지 얻지 못하는, 가장 많이 계산하는 기록이다.
    const half = (odd: number): Contents => {
      const games = Array.from({ length: 1000 }, (_, i): GameRecord => {
        const end = new Date(2000, 0, 1 + (i * 2 + odd) * 3, 12).toISOString()
        const { activeSlot: _slot, ...game } = realGame(`g${i * 2 + odd}`, {
          mode: 'daily',
          dailyDate: localDateOf(end),
          track: 'standard',
          startedAt: end,
          updatedAt: end,
        })
        return { ...game, status: 'completed', endedAt: end, result: RESULT }
      })
      const events = Object.fromEntries(games.map(({ id }) => [id, []]))
      return { games, events, dailies: [], achievements: [], trail: [], practice: [], settings: null }
    }
    const [mine, theirs] = [half(0), half(1)]
    const from = performance.now()
    expect(mergeBackups(mine, theirs, NOW).dailies).toHaveLength(2000)
    // 0.1초쯤 걸린다. 판마다 도전 기록 전체를 훑으면 3초를 넘는다.
    expect(performance.now() - from).toBeLessThan(1500)
  })
})
