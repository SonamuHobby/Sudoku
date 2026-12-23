import { beforeEach, describe, expect, it } from 'vitest'
import { PUZZLES } from '../../src/data/puzzles.ts'
import { digitToBit } from '../../src/engine/bitmask.ts'
import { parseGrid } from '../../src/engine/board.ts'
import type { CoachApi, CoachBoard, HintAction, HintView } from '../../src/engine/coachTypes.ts'
import { ringShape } from '../../src/engine/gameAnalysis.ts'
import { solveLogically } from '../../src/engine/logicalSolver.ts'
import { PEERS } from '../../src/engine/topology.ts'
import type { SolveStep } from '../../src/engine/types.ts'
import { type GameEvent, replayEvents } from '../../src/state/gameModel.ts'
import { createGameStore } from '../../src/state/createGameStore.ts'
import { DEFAULT_SETTINGS } from '../../src/state/createSettingsStore.ts'
import { MemoryRepository } from '../../src/storage/repository.ts'
import { localDateOf } from '../../src/storage/stats.ts'
import type { PersistedSettings, Session, SessionChange } from '../../src/storage/types.ts'

const [PUZZLE, OTHER] = PUZZLES.filter(p => p.difficulty === 'easy') as [
  (typeof PUZZLES)[number],
  (typeof PUZZLES)[number],
]
const GIVENS = parseGrid(PUZZLE.givens)!
const SOLUTION = solveLogically(GIVENS).values
const BLANKS = GIVENS.flatMap((value, cell) => (value ? [] : [cell]))
const GIVEN_CELL = GIVENS.findIndex(Boolean)
const [A, B, C] = BLANKS as [number, number, number]
const wrong = (cell: number): number => (SOLUTION[cell]! % 9) + 1

class TestRepository extends MemoryRepository {
  failing = false
  /** 저장된 판을 읽을 때 바꿔치기한다 */
  tamper: ((session: Session) => void) | null = null

  override async loadSession(id: string): Promise<Session | null> {
    const session = await super.loadSession(id)
    if (session) this.tamper?.(session)
    return session
  }
  override async saveTurn(change: SessionChange): Promise<void> {
    if (this.failing) throw new Error('저장 실패')
    await super.saveTurn(change)
  }
}

const VIEW: HintView = {
  sessionId: 'game-1',
  revision: 0,
  hintId: 'h1',
  stage: 1,
  kind: 'place',
  title: '확인해 볼 곳이 있습니다',
  message: '1행을 살펴보세요.',
  units: [0],
  cages: [],
  focusCells: [],
  links: [],
}

/** 정해 준 대로 답하는 코치. 답을 늦추면 그사이의 동작을 시험할 수 있다 */
class FakeCoach implements CoachApi {
  view: HintView = VIEW
  action: HintAction = { kind: 'PLACE_DIGIT', cell: A, digit: SOLUTION[A]! }
  verdict: 'correct' | 'partial' | 'wrong' | 'stale' = 'correct'
  none = false
  broken = false
  /** 켜면 release를 부를 때까지 답하지 않는다 */
  gate: Promise<void> = Promise.resolve()
  opens = 0

  private async wait<T>(reply: T): Promise<T> {
    await this.gate
    if (this.broken) throw new Error('Worker 오류')
    return reply
  }
  async open() {
    this.opens++
    return this.wait(
      this.none
        ? { status: 'none' as const, message: '지금은 드릴 힌트가 없습니다.' }
        : { status: 'ok' as const, view: this.view },
    )
  }
  async show(hintId: string, stage: 1 | 2 | 3) {
    return this.wait(hintId === this.view.hintId ? { ...this.view, stage } : null)
  }
  async attempt() {
    return this.wait(
      this.verdict === 'correct'
        ? { status: 'correct' as const, action: this.action, message: '맞습니다.' }
        : this.verdict === 'stale'
          ? { status: 'stale' as const }
          : { status: this.verdict, message: '다시 살펴보세요.' },
    )
  }
  async apply() {
    return this.wait(
      this.verdict === 'stale'
        ? { status: 'stale' as const }
        : { status: 'ok' as const, action: this.action, message: '적용했습니다.' },
    )
  }
  async explain(board: CoachBoard, cell: number, digit: number) {
    const { sessionId, revision } = board
    const message = '지금 단계에서는 뺄 수 없습니다.'
    return this.wait({
      sessionId,
      revision,
      cell,
      digit,
      excluded: false,
      message,
      units: [],
      focusCells: [],
    })
  }
}

let coach: FakeCoach
let repository: TestRepository
let settings: PersistedSettings
let clock: { ms: number }
let ids: number

const makeStore = () =>
  createGameStore({
    repository,
    coach,
    settings: () => settings,
    clock: () => clock.ms,
    now: () => new Date(2026, 11, 23, 9, 0, 0, clock.ms),
    newId: () => `game-${++ids}`,
  })
let store: ReturnType<typeof makeStore>
const state = () => store.getState()

/** 쌓인 저장이 끝날 때까지 기다린다. 메모리 저장은 마이크로태스크 안에서 끝난다. */
const settle = () => new Promise(resolve => setTimeout(resolve))
const place = (cell: number, digit = SOLUTION[cell]!): void => {
  clock.ms += 1000
  state().setCursor(cell)
  state().inputDigit(digit)
}

beforeEach(() => {
  repository = new TestRepository()
  coach = new FakeCoach()
  settings = { ...DEFAULT_SETTINGS }
  clock = { ms: 5_000 }
  ids = 0
  store = makeStore()
  state().startNew(PUZZLE, { mode: 'classic' })
})

describe('판의 시작과 교체', () => {
  it('첫 입력 전에는 저장하지 않고, 진행 중이던 판이 그대로 남는다', async () => {
    place(A)
    expect(await state().leave()).toBe(true)
    const [previous] = await repository.listActiveSessions()

    state().startNew(OTHER, { mode: 'classic', replaceId: previous!.id })
    clock.ms += 20_000
    state().setCursor(state().board.values.indexOf(0))
    state().heartbeat()
    state().pause('user')
    state().resume()
    expect(await state().leave()).toBe(true)
    expect((await repository.listActiveSessions()).map(s => s.id)).toEqual([previous!.id])
    expect(await repository.listPlayedPuzzles('easy')).toEqual([PUZZLE.id])
  })

  it('첫 입력을 하면 이전 판을 그만두고 새 판을 저장한다', async () => {
    place(A)
    await state().leave()
    state().startNew(OTHER, { mode: 'classic', replaceId: 'game-1' })
    const blank = state().board.values.indexOf(0)
    state().setCursor(blank)
    state().inputDigit(1, true)
    await settle()
    expect((await repository.listActiveSessions()).map(s => s.id)).toEqual(['game-2'])
    expect((await repository.loadSession('game-1'))!.game.status).toBe('abandoned')
    const session = await repository.loadSession('game-2')
    expect(session!.game).toMatchObject({ puzzleId: OTHER.id, revision: 1, difficulty: 'easy' })
    expect(session!.events).toHaveLength(1)
  })
})

describe('입력 규칙', () => {
  it('초기 숫자는 바뀌지 않고, 숫자 키는 같은 숫자를 강조한다', () => {
    state().setCursor(GIVEN_CELL)
    state().inputDigit(3)
    state().erase()
    state().toggleMemo()
    state().inputDigit(4)
    expect(state().board.values).toEqual(GIVENS)
    expect(state().board.revision).toBe(0)
    expect(state().shownDigit).toBe(4)
    state().setCursor(A)
    expect(state().shownDigit).toBe(0)
  })

  it('메모 모드와 반전 입력은 서로 반대로 동작한다', () => {
    state().setCursor(A)
    state().inputDigit(3, true)
    expect(state().board.notes[A]).toBe(digitToBit(3))
    state().toggleMemo()
    state().inputDigit(5)
    expect(state().board.notes[A]).toBe(digitToBit(3) | digitToBit(5))
    state().inputDigit(7, true)
    expect(state().board.values[A]).toBe(7)
    expect(state().board.notes[A]).toBe(0)
    // 숫자가 있는 칸에는 메모를 쓰지 않는다.
    state().inputDigit(5)
    expect(state().board.values[A]).toBe(7)
    expect(state().board.notes[A]).toBe(0)
  })

  it('숫자 고정: 숫자를 고르고 칸을 누르면 놓고, 다른 숫자가 있는 칸은 고르기만 한다', () => {
    place(A, 4)
    state().togglePin()
    expect(state().pin).toBe(0)
    const { revision } = state().board
    state().clickCell(B)
    expect(state().board.revision).toBe(revision)
    state().inputDigit(6)
    expect(state().pin).toBe(6)
    expect(state().board.revision).toBe(revision)
    state().clickCell(B)
    expect(state().board.values[B]).toBe(6)
    state().clickCell(A)
    expect(state().board.values[A]).toBe(4)
    expect(state().cursor).toBe(A)
    state().clickCell(GIVEN_CELL)
    expect(state().board.values[GIVEN_CELL]).toBe(GIVENS[GIVEN_CELL])
    // 같은 숫자를 다시 누르면 지운다.
    state().clickCell(B)
    expect(state().board.values[B]).toBe(0)
    state().toggleMemo()
    state().clickCell(C)
    expect(state().board.notes[C]).toBe(digitToBit(6))
    state().inputDigit(6)
    expect(state().pin).toBe(0)
    state().togglePin()
    expect(state().pin).toBeNull()
  })

  it('여러 칸을 고르면 확정 모드에서도 메모만 바꾸고, 확정한 칸은 빠진다', () => {
    place(A)
    state().selectRange(0, 80)
    const blanks = BLANKS.filter(cell => cell !== A)
    expect(state().multi).toEqual(blanks)
    state().inputDigit(2)
    expect(blanks.every(cell => state().board.notes[cell] === digitToBit(2))).toBe(true)
    expect(state().board.values.filter(Boolean)).toHaveLength(81 - blanks.length)
    state().undo()
    expect(state().board.notes.every(mask => mask === 0)).toBe(true)
    expect(state().multi).toEqual([])
  })

  it('여러 칸을 고른 상태의 클릭은 선택만 풀고 고정한 숫자를 놓지 않는다', () => {
    state().togglePin()
    state().inputDigit(6)
    state().toggleSelected(B)
    state().toggleSelected(C)
    const { revision } = state().board
    state().clickCell(B)
    expect(state().multi).toEqual([])
    expect(state().board.revision).toBe(revision)
    state().clickCell(B)
    expect(state().board.revision).toBe(revision + 1)
  })

  it('Ctrl로 하나씩 더하고 빼며, 한 칸만 남으면 일반 선택으로 돌아간다', () => {
    state().setCursor(A)
    state().toggleSelected(B)
    state().toggleSelected(GIVEN_CELL)
    expect(state().multi).toEqual([A, B])
    state().toggleSelected(A)
    expect(state().multi).toEqual([])
    expect(state().cursor).toBe(B)
  })

  it('Shift와 방향키는 시작한 칸을 유지한 채 직사각형으로 넓힌다', () => {
    const inRect = (r: number, c: number): number[] =>
      BLANKS.filter(cell => {
        const [row, col] = [Math.floor(cell / 9), cell % 9]
        return row >= 3 && row <= r && col >= 3 && col <= c
      })
    const check = (r: number, c: number): void => {
      const blanks = inRect(r, c)
      expect(state().multi).toEqual(blanks.length > 1 ? blanks : [])
      expect(state().cursor).toBe(r * 9 + c)
    }
    state().setCursor(3 * 9 + 3)
    state().moveCursor(0, 1, true)
    check(3, 4)
    state().moveCursor(1, 0, true)
    check(4, 4)
    state().moveCursor(1, 0, true)
    check(5, 4)
    state().moveCursor(0, 1, true)
    check(5, 5)
  })

  it('초기 숫자 칸에서 시작한 범위도 시작한 칸을 유지한다', () => {
    // 오른쪽으로 넓혔을 때 빈칸이 두 개가 안 되고, 아래까지 넓히면 시작 열의 빈칸이 들어와야 한다.
    const start = GIVENS.findIndex(
      (given, cell) =>
        given && cell % 9 < 8 && cell < 72 && !GIVENS[cell + 9] && !GIVENS[cell + 10],
    )
    expect(start).toBeGreaterThanOrEqual(0)
    state().setCursor(start)
    state().moveCursor(0, 1, true)
    expect(state().multi).toEqual([])
    state().moveCursor(1, 0, true)
    expect(state().multi).toContain(start + 9)
    expect(state().multi).toContain(start + 10)
  })

  it('되돌리기로 옮겨 간 칸에서 새로 범위를 고른다', () => {
    const top = BLANKS.find(cell => cell < 72 && !GIVENS[cell + 9])!
    const far = BLANKS.findLast(cell => cell > top + 18)!
    place(top)
    state().setCursor(far)
    state().undo()
    expect(state().cursor).toBe(top)
    state().moveCursor(1, 0, true)
    expect(state().multi).toEqual([top, top + 9])
  })

  it('방향키는 반대편으로 돌고, 범위 선택은 끝에서 멈춘다', () => {
    state().setCursor(0)
    state().moveCursor(-1, 0, false)
    expect(state().cursor).toBe(72)
    state().moveCursor(0, -1, false)
    expect(state().cursor).toBe(80)
    state().moveCursor(1, 0, true)
    expect(state().cursor).toBe(80)
  })

  it('숫자를 놓으면 메모를 지우되, 설정을 끄면 그대로 둔다', () => {
    const peer = BLANKS.find(cell => PEERS[A]!.includes(cell))!
    const digit = SOLUTION[A]!
    const note = (): void => {
      state().setCursor(peer)
      state().inputDigit(digit, true)
    }
    note()
    place(A)
    expect(state().board.notes[peer]).toBe(0)
    state().undo()
    expect(state().board.notes[peer]).toBe(digitToBit(digit))
    settings.autoClearNotes = false
    place(A)
    expect(state().board.notes[peer]).toBe(digitToBit(digit))
  })

  it('일시정지 중에는 입력을 받지 않는다', () => {
    state().setCursor(A)
    state().pause('user')
    state().inputDigit(1)
    state().erase()
    state().undo()
    state().fillNotes()
    state().toggleMemo()
    expect(state().board.revision).toBe(0)
    expect(state().memo).toBe(false)
  })
})

describe('기록', () => {
  it('실수는 놓을 때 한 번만 세고, 되돌리기와 다시 실행으로 늘거나 줄지 않는다', async () => {
    place(A, wrong(A))
    expect(state().mistakes).toBe(1)
    for (let i = 0; i < 3; i++) {
      state().undo()
      state().redo()
    }
    expect(state().mistakes).toBe(1)
    place(A, wrong(A)) // 같은 숫자를 다시 눌러 지우는 것은 실수가 아니다.
    expect(state().board.values[A]).toBe(0)
    expect(state().mistakes).toBe(1)
    place(A)
    expect(state().mistakes).toBe(1)
    await state().leave()
    expect((await repository.loadSession('game-1'))!.game.mistakes).toBe(1)
  })

  it('메모를 쓴 적이 있으면 지우거나 되돌려도 사용한 것으로 남는다', async () => {
    place(A)
    expect(state().usedNotes).toBe(false)
    state().setCursor(B)
    state().inputDigit(4, true)
    expect(state().usedNotes).toBe(true)
    state().undo()
    expect(state().usedNotes).toBe(true)
    await state().leave()
    expect((await repository.loadSession('game-1'))!.game.usedNotes).toBe(true)
  })

  it('일시정지한 시간은 세지 않는다', async () => {
    clock.ms += 3_000
    expect(state().elapsed()).toBe(3_000)
    place(A)
    state().pause('away')
    clock.ms += 600_000
    expect(state().elapsed()).toBe(4_000)
    state().pause('user')
    state().resume()
    clock.ms += 500
    expect(state().elapsed()).toBe(4_500)
    await state().leave()
    expect((await repository.loadSession('game-1'))!.game.elapsedMs).toBe(4_500)
  })

  it('입력이 없어도 경과 시간을 저장하고, 시간이 그대로면 저장하지 않는다', async () => {
    place(A)
    await settle()
    const revision = async () => (await repository.loadSession('game-1'))!.game.revision
    expect(await revision()).toBe(1)
    state().heartbeat()
    await settle()
    expect(await revision()).toBe(1)
    clock.ms += 10_000
    state().heartbeat()
    await settle()
    expect(await revision()).toBe(2)
    expect((await repository.loadSession('game-1'))!.game.elapsedMs).toBe(11_000)
  })
})

describe('이어하기', () => {
  it('보드, 메모, 시간, 되돌리기와 다시 실행까지 그대로 복원한다', async () => {
    place(A)
    state().setCursor(B)
    state().inputDigit(3, true)
    place(C, wrong(C))
    state().fillNotes()
    state().undo()
    state().toggleMemo()
    clock.ms += 2_000
    expect(await state().leave()).toBe(true)
    expect(state().info).toBeNull()
    const before = state()
    const elapsed = before.elapsed()

    clock.ms += 3_600_000
    store = makeStore()
    expect(await state().open('game-1')).toBe('opened')
    expect(state().board).toEqual(before.board)
    expect(state().board.redo).toHaveLength(1)
    expect(state().elapsed()).toBe(elapsed)
    expect(state()).toMatchObject({ memo: true, mistakes: 1, usedNotes: true, phase: 'playing' })
    expect(state().info!.solution).toEqual(SOLUTION)

    // 이어서 두고 다시 저장해도 순번과 저장 버전이 이어진다.
    state().redo()
    while (state().board.undo.length) state().undo()
    expect(state().board.values).toEqual(GIVENS)
    expect(await state().leave()).toBe(true)
    const { events } = (await repository.loadSession('game-1'))!
    expect(events.map(event => event.seq)).toEqual(events.map((_, i) => i + 1))
  })

  it('저장에 실패하면 판을 닫지 않고, 다시 저장한 뒤에는 닫는다', async () => {
    place(A)
    await settle()
    repository.failing = true
    place(B)
    expect(await state().leave()).toBe(false)
    expect(state().info).not.toBeNull()
    expect(state()).toMatchObject({ save: 'failed', phase: 'paused' })
    repository.failing = false
    state().retrySave()
    expect(await state().leave()).toBe(true)
    const [session] = await repository.listActiveSessions()
    expect(session!.values[B]).toBe(String(SOLUTION[B]))
  })

  it('다른 창이 먼저 저장하면 읽기 전용이 되고, 다시 불러오면 그 내용으로 이어 간다', async () => {
    place(A)
    await settle()
    const other = makeStore()
    await other.getState().open('game-1')
    other.getState().setCursor(B)
    other.getState().inputDigit(SOLUTION[B]!)
    await settle()

    place(C)
    await settle()
    expect(state().save).toBe('conflict')
    const { revision } = state().board
    const elapsed = state().elapsed()
    clock.ms += 5_000
    place(B)
    state().undo()
    expect(state().board.revision).toBe(revision)
    expect(state().elapsed()).toBe(elapsed)

    expect(await state().reload()).toBe('opened')
    expect(state().save).toBe('saved')
    expect(state().board.values[B]).toBe(SOLUTION[B])
    expect(state().board.values[C]).toBe(0)
  })

  const damage: [string, (session: Session) => void][] = [
    ['보드가 기록과 다름', s => (s.game.snapshot.values = PUZZLE.givens)],
    ['메모가 기록과 다름', s => (s.game.snapshot.notes[B] = 1)],
    ['기록 순번이 빠짐', s => s.events.splice(0, 1)],
    ['초기 숫자의 형식이 틀림', s => (s.game.givens = 'x'.repeat(81))],
    ['초기 숫자가 유일해가 아님', s => (s.game.givens = '0'.repeat(81))],
    [
      '재생할 수 없는 기록',
      s => s.events.push({ seq: s.events.length + 1, at: 0, type: 'redo' } as GameEvent),
    ],
  ]
  it.each(damage)('훼손된 판은 열지 않는다: %s', async (_, tamper) => {
    place(A)
    place(B)
    await state().leave()
    repository.tamper = tamper
    expect(await state().open('game-1')).toBe('damaged')
    expect(state().info).toBeNull()
    repository.tamper = null
    expect(await state().open('game-1')).toBe('opened')
  })

  it('없거나 끝난 판은 missing이다', async () => {
    expect(await state().open('없음')).toBe('missing')
    BLANKS.forEach(cell => place(cell))
    await settle()
    expect(await state().open('game-1')).toBe('missing')
  })
})

describe('완주', () => {
  it('마지막 칸을 채우면 시간을 멈추고 완료 기록과 결을 저장한다', async () => {
    BLANKS.slice(0, -1).forEach(cell => place(cell))
    expect(state().phase).toBe('playing')
    clock.ms += 30_000
    place(BLANKS.at(-1)!)
    expect(state().phase).toBe('finishing')
    const elapsed = state().elapsed()
    clock.ms += 9_000
    expect(state().elapsed()).toBe(elapsed)
    await settle()
    expect(state().phase).toBe('completed')

    const { game, events } = (await repository.loadSession('game-1'))!
    expect(game).toMatchObject({ status: 'completed', elapsedMs: elapsed, mistakes: 0 })
    expect(game.activeSlot).toBeUndefined()
    expect(game.snapshot.values).toBe(SOLUTION.join(''))
    expect(events.at(-1)).toMatchObject({
      type: 'finish',
      localDate: localDateOf(new Date(2026, 11, 23)),
    })
    const gaps = BLANKS.map((_, i) => (i + 1) * 1000 + (i === BLANKS.length - 1 ? 30_000 : 0))
    expect(game.result!.ring).toEqual(ringShape(gaps))
    expect(game.result!.ring).toHaveLength(BLANKS.length)
    expect(state().result).toEqual(game.result)
    expect(await repository.getRings({ from: '0000', to: '9999' })).toHaveLength(1)
  })

  it('가득 찼지만 틀린 보드는 완주가 아니고, 고치면 완주한다', async () => {
    place(A, wrong(A))
    BLANKS.slice(1).forEach(cell => place(cell))
    expect(state().board.values).not.toContain(0)
    expect(state().phase).toBe('playing')
    await settle()
    expect(await repository.listActiveSessions()).toHaveLength(1)
    place(A)
    await settle()
    expect(state().phase).toBe('completed')
    expect((await repository.loadSession('game-1'))!.game.mistakes).toBe(1)
  })

  it('완주한 판은 되돌리거나 고칠 수 없다', async () => {
    BLANKS.forEach(cell => place(cell))
    await settle()
    state().undo()
    place(A, wrong(A))
    state().erase()
    expect(state().phase).toBe('completed')
    expect(state().board.values).toEqual(SOLUTION)
  })
})

describe('알림', () => {
  it('충돌과 완성한 줄을 말하고, 충돌 표시를 끄면 충돌은 말하지 않는다', () => {
    const [cell, digit] = BLANKS.flatMap(blank =>
      PEERS[blank]!.filter(peer => GIVENS[peer]).map(peer => [blank, GIVENS[peer]!] as const),
    )[0]!
    place(cell, digit)
    expect(state().message.text).toContain('규칙 충돌')
    state().undo()
    settings.showConflicts = false
    const { id } = state().message
    place(cell, digit)
    expect(state().message.id).toBe(id)
    state().undo()
    BLANKS.filter(blank => blank < 9).forEach(blank => place(blank))
    expect(state().message.text).toContain('1행 완성')
  })
})

describe('힌트', () => {
  const step: SolveStep = {
    technique: 'NAKED_PAIR',
    cells: [A, B],
    digits: 3,
    units: [0],
    eliminations: [{ cell: C, mask: 0b11 }],
  }
  const eliminate: HintAction = {
    kind: 'ELIMINATE_NOTES',
    targets: step.eliminations,
    proof: step,
  }
  const toStage3 = async (): Promise<void> => {
    await state().requestHint()
    await state().requestHint()
    await state().requestHint()
  }
  const saved = async () => {
    await settle()
    return (await repository.loadSession('game-1'))!
  }

  it('단계를 하나씩 열고, 3단계에서 더 눌러도 넘어가지 않는다', async () => {
    await state().requestHint()
    expect(state().hint!.view!.stage).toBe(1)
    await state().requestHint()
    await state().requestHint()
    await state().requestHint()
    expect(state().hint!.view!.stage).toBe(3)
    expect(state().board.revision).toBe(0)
    expect(coach.opens).toBe(1)
    await state().showHintStage(1)
    expect(state().hint!.view!.stage).toBe(1)
  })

  it('같은 힌트는 닫았다 다시 열어도 한 번만 센다', async () => {
    await toStage3()
    state().closeHint()
    await state().requestHint()
    expect(state()).toMatchObject({ hintsUsed: 1, directReveals: 0 })
    coach.view = { ...VIEW, hintId: 'h2' }
    state().closeHint()
    await state().requestHint()
    expect(state().hintsUsed).toBe(2)
    const { game, events } = await saved()
    expect(game.hintsUsed).toBe(2)
    expect(events.map(event => event.type)).toEqual(['hint', 'hint'])
  })

  it('4단계는 3단계에서 단추를 눌렀을 때만 적용하고, 직접 적용으로 센다', async () => {
    await state().requestHint()
    await state().applyHint()
    expect(state().board.revision).toBe(0)
    await state().requestHint()
    await state().requestHint()
    await state().applyHint()
    expect(state().board.values[A]).toBe(SOLUTION[A])
    expect(state()).toMatchObject({ directReveals: 1, mistakes: 0, hint: null, cursor: A })
    expect(state().note).toBe('적용했습니다.')
    state().undo()
    expect(state().board.values[A]).toBe(0)
    expect(state().note).toBeNull()
    expect(state().directReveals).toBe(1)
  })

  it('메모가 없는 소거도 되돌리기 한 번이고, 다시 불러와도 증명이 남는다', async () => {
    coach.action = eliminate
    await toStage3()
    await state().applyHint()
    expect(state().board).toMatchObject({ proofs: [step], revision: 1 })
    expect(state().eliminated).toEqual(step.eliminations)
    state().undo()
    expect(state().board.proofs).toEqual([])
    expect(state().eliminated).toEqual([])
    state().redo()
    const { events } = await saved()
    expect(replayEvents(GIVENS, events).proofs).toEqual([step])
    await state().leave()
    store = makeStore()
    await state().open('game-1')
    expect(state().board.proofs).toEqual([step])
  })

  it('소거는 써 둔 메모에서도 지운다', async () => {
    state().setCursor(C)
    for (const digit of [1, 2, 5]) state().inputDigit(digit, true)
    coach.action = eliminate
    await toStage3()
    await state().applyHint()
    expect(state().board.notes[C]).toBe(digitToBit(5))
    state().undo()
    expect(state().board.notes[C]).toBe(0b10011)
  })

  it('직접 도전: 고르기, 부분 정답, 오답, 정답', async () => {
    const cands = Array<number>(81).fill(0)
    cands[C] = 0b11
    coach.view = { ...VIEW, kind: 'eliminate', cands }
    coach.action = eliminate
    await toStage3()
    state().startChallenge()
    state().togglePick(C, 1)
    state().togglePick(C, 2)
    state().togglePick(C, 2)
    state().togglePick(C, 9) // 후보가 아닌 숫자는 고를 수 없다.
    expect(state().hint!.picks).toEqual([{ cell: C, mask: 1 }])
    coach.verdict = 'partial'
    await state().submitChallenge()
    expect(state().hint).toMatchObject({ feedback: '다시 살펴보세요.', busy: false })
    expect(state().board.revision).toBe(0)
    state().togglePick(C, 2)
    expect(state().hint!.feedback).toBeNull()
    coach.verdict = 'correct'
    await state().submitChallenge()
    expect(state().board.proofs).toEqual([step])
    expect(state()).toMatchObject({ hintsUsed: 1, directReveals: 0, mistakes: 0, hint: null })
  })

  it('도전 중에 닫으면 도전만 끝나고 힌트는 남는다', async () => {
    coach.view = { ...VIEW, kind: 'eliminate', cands: Array<number>(81).fill(1) }
    await toStage3()
    state().startChallenge()
    state().closeHint()
    expect(state().hint).toMatchObject({ picks: null })
    state().closeHint()
    expect(state().hint).toBeNull()
  })

  it('숫자가 바뀌면 힌트를 닫고, 메모만 바뀌면 그대로 둔다', async () => {
    await state().requestHint()
    state().setCursor(B)
    state().inputDigit(4, true)
    expect(state().hint).not.toBeNull()
    place(A)
    expect(state().hint).toBeNull()
  })

  it('늦게 온 힌트는 바뀐 보드에 보이지 않고 세지도 않는다', async () => {
    let release = (): void => {}
    coach.gate = new Promise(resolve => (release = resolve))
    const pending = state().requestHint()
    expect(state().hint).toMatchObject({ view: null, busy: true })
    place(A)
    release()
    await pending
    expect(state()).toMatchObject({ hint: null, hintsUsed: 0 })
  })

  it('보드와 맞지 않는 적용은 버린다', async () => {
    await toStage3()
    coach.verdict = 'stale'
    await state().applyHint()
    expect(state()).toMatchObject({ hint: null, directReveals: 0 })
    expect(state().board.revision).toBe(0)
  })

  it('힌트가 없거나 준비하지 못하면 안내만 하고 세지 않는다', async () => {
    coach.none = true
    await state().requestHint()
    expect(state()).toMatchObject({ hint: null, hintsUsed: 0, note: '지금은 드릴 힌트가 없습니다.' })
    coach.broken = true
    await state().requestHint()
    expect(state().hint).toBeNull()
    expect(state().note).toContain('준비하지 못했습니다')
    // 실패한 뒤에도 게임은 이어진다.
    place(A)
    expect(state().board.values[A]).toBe(SOLUTION[A])
  })

  it('보던 단계를 저장했다가 다시 열 때 복원하고, 다시 세지 않는다', async () => {
    place(A)
    await state().requestHint()
    await state().requestHint()
    await state().leave()
    store = makeStore()
    await state().open('game-1')
    await settle()
    expect(state().hint!.view).toMatchObject({ hintId: 'h1', stage: 2 })
    expect(state().hintsUsed).toBe(1)
    // 근거가 달라졌으면 조용히 닫힌 채로 둔다.
    await state().leave()
    coach.view = { ...VIEW, hintId: 'h9' }
    store = makeStore()
    await state().open('game-1')
    await settle()
    expect(state().hint).toBeNull()
  })

  it('잘못 놓은 숫자는 4단계에서만 지운다', async () => {
    place(A, wrong(A))
    coach.action = { kind: 'FIX_ERROR', cell: A }
    await toStage3()
    expect(state().board.values[A]).toBe(wrong(A))
    await state().applyHint()
    expect(state().board.values[A]).toBe(0)
    expect(state()).toMatchObject({ mistakes: 1, directReveals: 1 })
  })

  it('후보 설명은 같은 보드의 같은 후보를 한 번만 센다', async () => {
    state().setCursor(A)
    state().toggleExplain()
    state().inputDigit(4)
    await settle()
    expect(state().explain).toMatchObject({ cell: A, reply: { digit: 4 } })
    expect(state().board.values[A]).toBe(0)
    state().inputDigit(4)
    await settle()
    expect(state().hintsUsed).toBe(1)
    state().inputDigit(5)
    await settle()
    expect(state().hintsUsed).toBe(2)
    state().setCursor(GIVEN_CELL)
    state().inputDigit(5)
    await settle()
    expect(state().hintsUsed).toBe(2)
    state().setCursor(B)
    expect(state().explain).toEqual({ cell: B, reply: null })
    state().toggleExplain()
    expect(state().explain).toBeNull()
  })
})

describe('마법봉', () => {
  beforeEach(() => state().startNew(PUZZLE, { mode: 'classic' }))

  it('한 번 부르면 답까지 보여 주기만 하고, 한 번 더 부르면 그대로 놓는다', async () => {
    await state().useWand()
    expect(state().wand?.found).toMatchObject({ view: { stage: 3 }, action: { cell: A } })
    expect(state().board.revision).toBe(0)
    expect(state()).toMatchObject({ hintsUsed: 1, directReveals: 0, hint: null })
    await state().useWand()
    expect(state().board.values[A]).toBe(SOLUTION[A])
    expect(state()).toMatchObject({ hintsUsed: 1, directReveals: 1, mistakes: 0, wand: null })
    state().undo()
    expect(state().board.values[A]).toBe(0)
  })

  it('찾는 동안 다시 눌러도 놓지 않고, 그사이 보드가 바뀌면 보여 주지 않는다', async () => {
    let release = (): void => {}
    coach.gate = new Promise(resolve => (release = resolve))
    const pending = state().useWand()
    await state().useWand()
    expect(state().board.revision).toBe(0)
    place(B)
    release()
    await pending
    expect(state()).toMatchObject({ wand: null, hintsUsed: 0 })
  })

  it('힌트로 이미 본 근거는 다시 세지 않고, 닫으면 아무것도 바꾸지 않는다', async () => {
    await state().requestHint()
    await state().useWand()
    expect(state()).toMatchObject({ hintsUsed: 1, hint: null })
    state().closeHint()
    expect(state()).toMatchObject({ wand: null, directReveals: 0 })
    expect(state().board.values[A]).toBe(0)
  })

  it('찾지 못하면 안내만 하고 세지 않는다', async () => {
    coach.none = true
    await state().useWand()
    expect(state()).toMatchObject({ wand: null, hintsUsed: 0, note: '지금은 드릴 힌트가 없습니다.' })
    coach.none = false
    coach.verdict = 'stale'
    await state().useWand()
    expect(state()).toMatchObject({ wand: null, hintsUsed: 0 })
    expect(state().note).toContain('준비하지 못했습니다')
  })
})

describe('칸 옆 숫자판', () => {
  beforeEach(() => state().startNew(PUZZLE, { mode: 'classic' }))

  it('숫자 고정을 켰어도 고른 숫자를 넣고, 메모 모드면 메모로 적는다', () => {
    state().togglePin()
    state().inputDigit(5)
    state().putDigit(A, SOLUTION[A]!)
    expect(state().board.values[A]).toBe(SOLUTION[A])
    expect(state().pin).toBe(5)
    state().toggleMemo()
    state().putDigit(B, 3)
    expect(state().board.notes[B]).toBe(digitToBit(3))
    state().putDigit(GIVEN_CELL, 1)
    expect(state().board.values[GIVEN_CELL]).toBe(GIVENS[GIVEN_CELL])
  })
})

describe('한 번에 마무리', () => {
  it('남은 칸을 한 동작으로 채우고 완주한다', async () => {
    BLANKS.slice(0, -5).forEach(cell => place(cell))
    state().finishSweep()
    expect(state().phase).toBe('finishing')
    expect(state().effect).toMatchObject({ sound: 'clear' })
    expect(state().effect!.swept).toHaveLength(5)
    await settle()
    expect(state()).toMatchObject({ phase: 'completed', hintsUsed: 0, mistakes: 0 })
    const { events } = (await repository.loadSession('game-1'))!
    expect(events.at(-2)).toMatchObject({ type: 'change', kind: 'sweep' })
  })

  it('맞지 않는 칸이 있으면 채우지 않고, 어디인지 말하지 않으며, 도움으로 센다', () => {
    place(A, wrong(A))
    BLANKS.slice(1, -3).forEach(cell => place(cell))
    const { revision } = state().board
    state().finishSweep()
    expect(state().board.revision).toBe(revision)
    expect(state().hintsUsed).toBe(1)
    expect(state().note).toContain('맞지 않는 칸')
    state().finishSweep()
    expect(state().hintsUsed).toBe(1)
  })

  it('빈칸이 9개보다 많으면 아무 일도 하지 않는다', () => {
    BLANKS.slice(0, -10).forEach(cell => place(cell))
    state().finishSweep()
    expect(state().board.values.filter(value => !value)).toHaveLength(10)
    expect(state().note).toBeNull()
  })
})

describe('체크포인트', () => {
  it('보관한 보드로 한 번에 돌아가고, 되돌릴 수 있으며, 다시 열어도 남는다', async () => {
    place(A)
    state().saveCheckpoint('  갈림길 ')
    const [point] = state().board.checkpoints
    expect(point).toMatchObject({ name: '갈림길' })
    place(B)
    place(C, wrong(C))
    state().restoreCheckpoint(point!.id)
    expect(state().board.values[A]).toBe(SOLUTION[A])
    expect(state().board.values[B]).toBe(0)
    expect(state().board.values[C]).toBe(0)
    expect(state().mistakes).toBe(1)
    state().undo()
    expect(state().board.values[B]).toBe(SOLUTION[B])
    await state().leave()
    store = makeStore()
    expect(await state().open('game-1')).toBe('opened')
    expect(state().board.checkpoints).toEqual([point])
    state().restoreCheckpoint(point!.id)
    expect(state().board.values[B]).toBe(0)
  })

  it('이름이 비었으면 만들지 않고, 지금과 같은 보드면 기록하지 않는다', () => {
    place(A)
    state().saveCheckpoint('   ')
    expect(state().board.checkpoints).toEqual([])
    state().saveCheckpoint('여기')
    const { revision } = state().board
    state().restoreCheckpoint(state().board.checkpoints[0]!.id)
    expect(state().board.revision).toBe(revision)
  })
})

describe('연출 신호', () => {
  it('한 동작에 대표 소리 하나를 충돌, 유닛 완성, 입력 순으로 고른다', () => {
    const row = BLANKS.filter(blank => blank < 9)
    row.slice(0, -1).forEach(blank => place(blank))
    const { id } = state().effect!
    expect(state().effect).toMatchObject({ sound: 'place', units: [] })
    place(row.at(-1)!)
    expect(state().effect).toMatchObject({ id: id + 1, sound: 'unit' })
    expect(state().effect!.units).toContain(0)
    state().undo()
    expect(state().effect).toMatchObject({ sound: 'erase', units: [] })
    state().redo()
    expect(state().effect!.units).toEqual([])
  })

  it('새 판을 열어도 앞 판의 연출과 번호가 겹치지 않는다', () => {
    place(A)
    const { id } = state().effect!
    state().startNew(OTHER, { mode: 'classic', replaceId: 'game-1' })
    expect(state().effect).toBeNull()
    state().inputDigit(1)
    expect(state().effect!.id).toBeGreaterThan(id)
  })

  it('정답과 다른 숫자라는 사실은 바로 알려 주는 판에서만 소리로 알린다', () => {
    const quiet = BLANKS.flatMap(cell =>
      [1, 2, 3, 4, 5, 6, 7, 8, 9]
        .filter(d => d !== SOLUTION[cell] && !PEERS[cell]!.some(peer => GIVENS[peer] === d))
        .map(digit => [cell, digit] as const),
    )[0]!
    place(...quiet)
    expect(state().effect!.sound).toBe('place')
    expect(state().message.text).toBe('')
    state().undo()
    // 풀던 판의 방식은 설정을 바꿔도 그대로다.
    settings.checkAnswers = true
    place(...quiet)
    expect(state().effect!.sound).toBe('place')
    state().startNew(PUZZLE, { mode: 'classic', replaceId: 'game-1' })
    place(...quiet)
    expect(state().effect!.sound).toBe('conflict')
  })

  it('TC-UNIT-21 풀이 방식은 판과 함께 저장되고, 다시 열어도 그대로다', async () => {
    expect(state().info!.checked).toBeUndefined()
    settings.checkAnswers = true
    state().startNew(PUZZLE, { mode: 'classic' })
    place(A)
    const { id } = state().info!
    await state().leave()
    settings.checkAnswers = false
    expect(await state().open(id)).toBe('opened')
    expect(state().info!.checked).toBe(true)
    expect((await repository.loadSession(id))!.game.checked).toBe(true)
  })
})

describe('슬롯과 도장', () => {
  it('오늘의 도전과 숲길은 클래식과 따로 이어진다', async () => {
    place(A)
    await state().leave()
    const daily = { mode: 'daily', dailyDate: '2026-12-23', track: 'standard' } as const
    state().startNew(OTHER, daily)
    state().setCursor(state().board.values.indexOf(0))
    state().inputDigit(1, true)
    await state().leave()
    const sessions = await repository.listActiveSessions()
    expect(sessions.map(session => session.mode).sort()).toEqual(['classic', 'daily'])
    const game = (await repository.loadSession('game-2'))!.game
    expect(game).toMatchObject({ activeSlot: 'daily:2026-12-23:standard', ...daily })
    await state().open('game-2')
    expect(state().info).toMatchObject(daily)
  })

  it('이전 기록이 3판이 될 때부터 내 기록 도장을 비교한다', async () => {
    const play = async (msPerCell: number): Promise<void> => {
      await settle()
      for (const cell of BLANKS) {
        clock.ms += msPerCell - 1000
        place(cell)
      }
      await settle()
    }
    for (const _ of [1, 2, 3]) {
      await play(3_000)
      expect(state().result!.seals.beatMyPace).toBeNull()
      state().startNew(PUZZLE, { mode: 'classic' })
    }
    await play(2_000)
    expect(state().result!.seals).toEqual({ noHint: true, noMistake: true, beatMyPace: true })
    expect(state().paceSamples).toBe(3)
    state().startNew(PUZZLE, { mode: 'classic' })
    await play(4_000)
    expect(state().result!.seals.beatMyPace).toBe(false)
  })
})
