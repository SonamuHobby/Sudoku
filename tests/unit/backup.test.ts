import { beforeAll, describe, expect, it } from 'vitest'
import { PUZZLES } from '../../src/data/puzzles.ts'
import { formatGrid, parseGrid } from '../../src/engine/board.ts'
import { solveExact } from '../../src/engine/exactSolver.ts'
import { solveLogically } from '../../src/engine/logicalSolver.ts'
import type { Cage, Rating, VariantPayload } from '../../src/engine/types.ts'
import { createBoard, type GameEvent, planNotes, replayEvents } from '../../src/state/gameModel.ts'
import { BackupError, checkBackup } from '../../src/storage/backup.ts'
import { MemoryRepository } from '../../src/storage/repository.ts'
import type { NewGame, SessionChange, SudokuBackupBundleV1 } from '../../src/storage/types.ts'
import { realGame, RESULT, SETTINGS, solving, turn } from '../contract/repositoryContract.ts'

const at = (minute: number): string => new Date(Date.UTC(2026, 11, 23, 3, minute)).toISOString()

function ratingOf(givens: string): Rating {
  const result = solveLogically(parseGrid(givens)!)
  if (result.status !== 'solved' || !result.rating) throw new Error('채점할 수 없는 문제')
  return result.rating
}

/** 빈칸 하나에 메모를 쓴 변경 */
function noteTurn(game: NewGame): SessionChange {
  const givens = parseGrid(game.givens)!
  const changes = planNotes(createBoard(givens), [givens.indexOf(0)], 5)
  const events: GameEvent[] = [{ seq: 1, at: 0, type: 'change', kind: 'note', changes }]
  const { notes, revision } = replayEvents(givens, events)
  const snapshot = { ...game.snapshot, notes, boardRevision: revision }
  return { ...turn(game.id, 0), snapshot, events }
}

/** 가로로 두 칸씩 묶은 케이지. 행의 마지막 칸은 한 칸짜리다 */
function cagesOf(solution: readonly number[]): Cage[] {
  const cages: Cage[] = []
  for (let cell = 0; cell < 81; cell++) {
    if ((cell % 9) % 2 === 1) continue
    const cells = cell % 9 === 8 ? [cell] : [cell, cell + 1]
    cages.push({ id: cages.length, sum: cells.reduce((n, c) => n + solution[c]!, 0), cells })
  }
  return cages
}

let good: SudokuBackupBundleV1

beforeAll(async () => {
  const repository = new MemoryRepository()
  const finish = async (game: NewGame, minute: number) => {
    await repository.startGame(game)
    await repository.finishGame(solving(game, at(minute), '2026-12-23'), RESULT)
  }
  const expert = PUZZLES.find(p => p.difficulty === 'expert')!
  const rating = ratingOf(expert.givens)
  await finish(
    realGame('a', { puzzleId: expert.id, givens: expert.givens, difficulty: 'expert', rating }),
    1,
  )
  await finish(realGame('b', { mode: 'daily', dailyDate: '2026-12-23', track: 'easy' }), 2)
  await finish(realGame('c', { mode: 'trail', technique: 'X_WING', trailStep: 'gate' }), 3)
  const playing = realGame('d')
  await repository.startGame(playing)
  await repository.saveTurn(noteTurn(playing))
  await repository.startGame(realGame('e', { mode: 'custom' }))
  await repository.recordPractice({
    id: 'p',
    technique: 'X_WING',
    drillId: 'd',
    firstTry: true,
    assisted: false,
    completedAt: at(4),
  })
  await repository.saveSettings(SETTINGS)
  good = JSON.parse(JSON.stringify(await repository.exportBackupBundle(at(5))))
})

/** 정상 백업을 한 곳만 망가뜨려 검사하고 사용자에게 보일 이유를 돌려준다. */
function reasonFor(spoil: (bundle: SudokuBackupBundleV1) => void): string {
  const bundle = structuredClone(good)
  spoil(bundle)
  try {
    checkBackup(bundle)
  } catch (error) {
    expect(error).toBeInstanceOf(BackupError)
    return (error as Error).message
  }
  return '통과'
}

describe('TC-UNIT-11 백업 검사', () => {
  it('정상 백업은 내용을 바꾸지 않고 통과시킨다', () => {
    const { app: _, schemaVersion: __, ...contents } = good
    expect(checkBackup(good)).toEqual(contents)
    expect(good.games).toHaveLength(5)
    expect(good.games[0]!.rating.path.length).toBeGreaterThan(40)
  })

  it('주간과 월간 도전을 내보내고 되돌린다', async () => {
    const repository = new MemoryRepository()
    const periods = [
      ['weekly', '2026-12-20', 'week'],
      ['monthly', '2026-12-01', 'month'],
      ['daily', '2026-12-20', 'standard'],
    ] as const
    for (const [i, [mode, dailyDate, track]] of periods.entries()) {
      const game = realGame(`${i}`, { mode, dailyDate, track })
      await repository.startGame(game)
      await repository.finishGame(solving(game, at(i + 1), '2026-12-23'), RESULT)
    }
    await repository.startGame(
      realGame('next', { mode: 'weekly', dailyDate: '2026-12-27', track: 'week' }),
    )
    const bundle = JSON.parse(JSON.stringify(await repository.exportBackupBundle(at(9))))
    const restored = new MemoryRepository()
    await restored.importBackupBundle(bundle)
    expect(await restored.exportBackupBundle(at(9))).toEqual(bundle)
    expect((await restored.listDailyRecords()).map(r => `${r.date} ${r.track} ${r.onDay}`)).toEqual([
      '2026-12-01 month true',
      '2026-12-20 standard false',
      '2026-12-20 week true',
    ])

    const spoiled = (change: (game: SudokuBackupBundleV1['games'][number]) => void) => () => {
      const copy = structuredClone(bundle) as SudokuBackupBundleV1
      change(copy.games.find(({ id }) => id === 'next')!)
      return checkBackup(copy)
    }
    expect(spoiled(game => (game.dailyDate = '2026-12-28'))).toThrow(/맞지 않습니다/)
    expect(spoiled(game => (game.track = 'month'))).toThrow(/맞지 않습니다/)
    expect(spoiled(game => (game.mode = 'daily'))).toThrow(/맞지 않습니다/)
  })

  it('기록이 하나도 없는 백업과, 새 항목이 없던 이전 설정을 받는다', async () => {
    const empty = await new MemoryRepository().exportBackupBundle(at(0))
    expect(checkBackup(empty)).toMatchObject({ games: [], settings: null })
    const settings = { largeNotes: true, lastDifficulty: 'hard' }
    expect(checkBackup({ ...empty, settings }).settings).toEqual(settings)
  })

  it('모르는 항목은 저장하지 않는다', () => {
    const extra = { ...structuredClone(good), hack: 1 }
    Object.assign(extra.games[0]!, { hack: 1 })
    expect(JSON.stringify(checkBackup(extra))).not.toContain('hack')
  })

  it('다른 파일, 오래되었거나 새로운 버전을 구분해 알린다', () => {
    for (const other of [null, 'text', 3, [], {}, { app: 'other', schemaVersion: 1 }]) {
      expect(() => checkBackup(other)).toThrow('소나무 스도쿠의 백업 파일이 아닙니다.')
    }
    const version = (schemaVersion: unknown) => reasonFor(b => Object.assign(b, { schemaVersion }))
    expect(version(2)).toMatch(/더 새로운 버전/)
    expect(version(0)).toMatch(/지원하지 않는 버전/)
    expect(version('1')).toMatch(/지원하지 않는 버전/)
    expect(version(undefined)).toMatch(/지원하지 않는 버전/)
  })

  const place = (reason: string): string | undefined => /\((.*)\)\.$/.exec(reason)?.[1]

  it.each<[string, (b: SudokuBackupBundleV1) => void, string]>([
    ['80자 문제', b => (b.games[0]!.givens = b.games[0]!.givens.slice(1)), '1번째 판 givens'],
    ['82자 값', b => (b.games[1]!.snapshot.values += '1'), '2번째 판 snapshot.values'],
    ['숫자가 아닌 글자', b => (b.games[0]!.givens = `x${'0'.repeat(80)}`), '1번째 판 givens'],
    ['메모 512', b => (b.games[2]!.snapshot.notes[7] = 512), '3번째 판 snapshot.notes.7'],
    ['음수 메모', b => (b.games[2]!.snapshot.notes[7] = -1), '3번째 판 snapshot.notes.7'],
    ['소수 메모', b => (b.games[2]!.snapshot.notes[7] = 1.5), '3번째 판 snapshot.notes.7'],
    ['메모 80칸', b => b.games[0]!.snapshot.notes.pop(), '1번째 판 snapshot.notes'],
    ['모르는 모드', b => Object.assign(b.games[0]!, { mode: 'x' }), '1번째 판 mode'],
    ['빠진 항목', b => Reflect.deleteProperty(b.games[0]!, 'theme'), '1번째 판 theme'],
    ['글자로 된 시간', b => Object.assign(b.games[0]!, { elapsedMs: '9' }), '1번째 판 elapsedMs'],
    ['없는 시각', b => (b.games[0]!.startedAt = '2026-13-01T00:00:00.000Z'), '1번째 판 startedAt'],
    ['UTC가 아닌 시각', b => (b.games[0]!.startedAt = '2026-12-23 10:00'), '1번째 판 startedAt'],
    ['없는 날짜', b => (b.games[1]!.dailyDate = '2026-02-30'), '2번째 판 dailyDate'],
    ['윤년이 아닌 2월 29일', b => (b.dailies[0]!.date = '2027-02-29'), '1번째 도전 기록 date'],
    ['모르는 기록', b => Object.assign(b.events.a![0]!, { type: 'x' }), '입력 기록 a.0'],
    ['타고난 속성 이름', b => Object.assign(b.events.a![0]!, { type: 'toString' }), '입력 기록 a.0'],
    [
      '없는 칸',
      b => Object.assign((b.events.a![0] as { changes: object[] }).changes[0]!, { cell: 81 }),
      '입력 기록 a.0.changes.0.cell',
    ],
    ['모르는 업적', b => Object.assign(b.achievements[0]!, { code: 'X' }), '1번째 업적 code'],
    ['모르는 기법', b => Object.assign(b.trail[0]!, { technique: 'X' }), '1번째 숲길 기록 technique'],
    ['음량 2', b => (b.settings!.volume = 2), '설정 volume'],
    ['목록이 아닌 판', b => Object.assign(b, { games: {} }), '판'],
    ['내보낸 시각', b => (b.exportedAt = ''), '내보낸 시각'],
  ])('형식: %s', (_, spoil, expected) => {
    expect(place(reasonFor(spoil))).toBe(expected)
  })

  it.each<[string, (b: SudokuBackupBundleV1) => void, RegExp]>([
    ['빠진 입력 기록', b => delete b.events.d, /시작한 판의 입력 기록이 없습니다/],
    ['없는 판의 입력 기록', b => (b.events.ghost = []), /백업에 없는 판/],
    ['없는 판의 업적', b => (b.achievements[0]!.gameId = 'ghost'), /백업에 없는 판/],
    ['완주한 판이 없는 날짜', b => (b.dailies[0]!.date = '2026-12-22'), /완주한 판이 없는/],
    ['같은 판', b => b.games.push(b.games[0]!), /같은 판이 두 번/],
    ['같은 업적', b => b.achievements.push(b.achievements[0]!), /같은 업적이 두 번/],
    ['같은 정거장', b => b.trail.push(b.trail[0]!), /같은 숲길 정거장이 두 번/],
    ['같은 날짜와 트랙', b => b.dailies.push(b.dailies[0]!), /같은 기간의 도전 기록이 두 번/],
    ['겹친 슬롯', b => (b.games[4]!.activeSlot = 'classic'), /진행 중인 판이 같은 자리에/],
    ['끝났는데 남은 슬롯', b => (b.games[0]!.activeSlot = 'x'), /서로 맞지 않습니다/],
    ['슬롯이 없는 진행 판', b => delete b.games[3]!.activeSlot, /서로 맞지 않습니다/],
    ['결과가 없는 완주', b => delete b.games[0]!.result, /서로 맞지 않습니다/],
    ['날짜가 없는 오늘의 도전', b => delete b.games[1]!.dailyDate, /완주한 판이 없는|맞지 않습니다/],
    ['도움보다 많은 직접 적용', b => (b.games[0]!.directReveals = 9), /서로 맞지 않습니다/],
  ])('참조와 상태: %s', (_, spoil, expected) => {
    expect(reasonFor(spoil)).toMatch(expected)
  })

  it('처음부터 있던 숫자가 바뀌었으면 거절한다', () => {
    const given = good.games[3]!.givens.search(/[1-9]/)
    const flip = (text: string): string => {
      const digit = (Number(text[given]) % 9) + 1
      return text.slice(0, given) + digit + text.slice(given + 1)
    }
    const values = reasonFor(b => (b.games[3]!.snapshot.values = flip(b.games[3]!.snapshot.values)))
    expect(values).toMatch(/처음부터 있던 숫자가 바뀌어/)
    const change = { cell: given, prevValue: 1, nextValue: 2, prevNotes: 0, nextNotes: 0 }
    const event: GameEvent = { seq: 2, at: 1, type: 'change', kind: 'place', changes: [change] }
    expect(reasonFor(b => b.events.d!.push(event))).toMatch(/숫자를 바꾼 입력 기록/)
  })

  it('입력 기록의 순번이나 재생 결과가 다르면 거절한다', () => {
    expect(reasonFor(b => b.events.a!.splice(3, 1))).toMatch(/순서가 이어지지 않습니다/)
    expect(reasonFor(b => (b.events.a![0]!.seq = 2))).toMatch(/순서가 이어지지 않습니다/)
    const replay = /다시 실행한 결과가 저장된 보드와 다릅니다/
    expect(reasonFor(b => b.events.d!.pop())).toMatch(replay)
    expect(reasonFor(b => (b.games[3]!.snapshot.notes[80] ^= 1))).toMatch(replay)
    // 되돌릴 동작이 없는 되돌리기
    expect(reasonFor(b => b.events.e!.push({ seq: 1, at: 0, type: 'undo' }))).toMatch(replay)
  })

  it('답이 여럿이거나 없는 문제, 덜 채운 완주를 거절한다', () => {
    const swap = (givens: string) =>
      reasonFor(b => {
        const game = b.games[4]!
        game.givens = givens
        game.snapshot.values = givens
      })
    expect(swap('0'.repeat(81))).toMatch(/답이 하나로 정해지는 문제가 아닙니다/)
    expect(swap(`11${'0'.repeat(79)}`)).toMatch(/답이 하나로 정해지는 문제가 아닙니다/)
    const unfinished = reasonFor(b => {
      const { activeSlot: _, ...game } = b.games[3]!
      b.games[3] = { ...game, status: 'completed', endedAt: at(9), result: RESULT }
    })
    expect(unfinished).toMatch(/보드가 완성되어 있지 않습니다/)
  })

  it('기록이 지나치게 많으면 내용을 보기 전에 거절한다', () => {
    expect(reasonFor(b => (b.games = Array(20_001).fill(b.games[0])))).toMatch(/너무 많아/)
    expect(reasonFor(b => (b.events.d = Array(50_001).fill(b.events.d![0])))).toMatch(/너무 많아/)
    expect(reasonFor(b => (b.practice = Array(200_001).fill(null)))).toMatch(/너무 많아/)
  })

  it('변형 판은 그 판의 규칙으로 유일해와 완주를 확인한다', async () => {
    // 1과 9를 모두 비우면 클래식으로는 둘을 바꾼 답도 맞고, 케이지의 합까지 봐야 하나로 정해진다.
    const solution = parseGrid(good.games[1]!.snapshot.values)!
    const blanked = solution.map(v => (v === 1 || v === 9 ? 0 : v))
    const givens = formatGrid(blanked)
    expect(solveExact(blanked).status).toBe('multiple')
    const variant: VariantPayload = { kind: 'killer', cages: cagesOf(solution) }
    const repository = new MemoryRepository()
    const game = realGame('k', { mode: 'killer', givens, variant })
    await repository.startGame(game)
    await repository.finishGame(solving(game, at(1), '2026-12-23'), RESULT)
    const bundle = await repository.exportBackupBundle(at(2))
    expect(checkBackup(bundle).games[0]!.variant).toEqual(variant)

    const spoiled = (spoil: (killer: { cages: Cage[] }) => void): (() => unknown) => {
      const copy = structuredClone(bundle)
      spoil(copy.games[0]!.variant as { cages: Cage[] })
      return () => checkBackup(copy)
    }
    expect(spoiled(({ cages }) => cages[0]!.sum++)).toThrow(/답이 하나로/)
    expect(spoiled(({ cages }) => cages[0]!.cells.push(2))).toThrow(/케이지가 서로 겹칩니다/)
    const classic = structuredClone(bundle)
    delete classic.games[0]!.variant
    expect(() => checkBackup(classic)).toThrow(/서로 맞지 않습니다/)
  })
})
