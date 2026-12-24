import { create } from 'zustand'
import { conflictCells, formatGrid, isSolved, parseGrid } from '../engine/board.ts'
import type { CoachApi, CoachBoard, HintAction } from '../engine/coachTypes.ts'
import { solveExact } from '../engine/exactSolver.ts'
import { analyzeGame, sealsOf } from '../engine/gameAnalysis.ts'
import { applyStep, createState, nextStep, solveLogically } from '../engine/logicalSolver.ts'
import { isChallenge } from '../engine/seed.ts'
import { techniqueOf } from '../engine/techniques/index.ts'
import { colOf, CLASSIC, rowOf, type Rules, rulesFor } from '../engine/topology.ts'
import type { Elimination, SolveStep, Values } from '../engine/types.ts'
import { t } from '../i18n/index.ts'
import type { ISudokuRepository } from '../storage/repository.ts'
import { localDateOf } from '../storage/stats.ts'
import type {
  GameResult,
  NewGame,
  PersistedSettings,
  Progress,
  SessionChange,
  Snapshot,
} from '../storage/types.ts'
import {
  applyEvent,
  type Board,
  type CellChange,
  type ChangeKind,
  createBoard,
  type GameEvent,
  planAutoNotes,
  planEliminations,
  planErase,
  planNotes,
  planPlace,
  planRestore,
  planSweep,
  replayEvents,
  writesNotes,
} from './gameModel.ts'
import type { Effect, GameInfo, GameState, HintState, SoundName, StartOptions } from './gameTypes.ts'
import { SaveQueue } from './saveQueue.ts'

export type * from './gameTypes.ts'

export interface GameDeps {
  repository: ISudokuRepository
  coach: CoachApi
  settings: () => PersistedSettings
  /** 단조 증가하는 시계(ms) */
  clock?: () => number
  now?: () => Date
  newId?: () => string
}

const LINES = ['row', 'col', 'box'] as const
export const unitName = (unit: number): string => {
  const line = LINES[Math.floor(unit / 9)]
  if (line) return t(`store.unit.${line}`, { number: (unit % 9) + 1 })
  return t(unit === 27 ? 'store.unit.diagonalDown' : 'store.unit.diagonalUp')
}

/** 진행 중인 판이 하나만 있는 자리. 도전은 기간과 트랙마다 따로 둔다. */
export const slotOf = ({ mode, dailyDate, track }: StartOptions): string =>
  isChallenge(mode) ? `daily:${dailyDate}:${track}` : mode

/** 이 수 이하로 남으면 한 번에 마무리 단추가 나온다. 보드가 맞는지와는 관계없다. */
export const SWEEP_MAX = 9
const PACE_GAMES = 5

const digitsOf = (values: Values, unit: readonly number[]): boolean =>
  new Set(unit.map(cell => values[cell] || -cell - 1)).size === 9 && unit.every(cell => values[cell])

/** 단일 후보만 이어서 끝까지 채울 수 있으면 그 순서를 돌려준다. */
function sweepOrder(values: Values, rules: Rules): { cell: number; digit: number }[] | null {
  const state = createState(values, rules)
  const singles = [techniqueOf('NAKED_SINGLE')]
  if (rules.kind === 'killer') singles.push(techniqueOf('CAGE_SUM'))
  const order: { cell: number; digit: number }[] = []
  while (state.values.includes(0)) {
    const step = nextStep(state, singles)
    if (!step) return null
    applyStep(state, step)
    if (step.place) order.push(step.place)
  }
  return order
}

type Move = {
  kind: ChangeKind
  changes: CellChange[]
  mistake?: boolean
  proof?: SolveStep
  proofs?: readonly SolveStep[]
}

const CLOSED_HELP = { hint: null, explain: null, wand: null, note: null, eliminated: [] }
const HELP_FAILED = t('store.helpFailed')

export function createGameStore({
  repository,
  coach,
  settings,
  clock = () => performance.now(),
  now = () => new Date(),
  newId = () => crypto.randomUUID(),
}: GameDeps) {
  return create<GameState>()((set, get) => {
    // 화면을 다시 그릴 필요가 없는 값은 상태 밖에 둔다. 경과 시간이 보드를 매초 다시 그리지 않는다.
    let queue: SaveQueue
    let unsaved: { game: NewGame; replaceId?: string } | null = null
    let saveRevision = 0
    let history: GameEvent[] = []
    let spent = 0
    let savedElapsed = 0
    let runningSince: number | null = null
    /** 내 기록 도장에 쓸 최근 시간. 읽는 중이면 null */
    let recentMs: number[] | null = null
    let recentLoading: Promise<void> = Promise.resolve()
    let finishing: Promise<void> | null = null
    /** 숫자나 증명이 바뀔 때만 늘어난다. 메모만 고칠 때는 열어 둔 힌트가 유효하다. */
    let logicRevision = 0
    /** 기다리는 도움 요청의 번호. 바뀌면 늦게 온 응답을 버린다. */
    let helpToken = 0
    let askedWhy = new Set<string>()
    let checkedRevision = -1
    /** 판이 바뀌어도 되돌아가지 않는다. 앞 판의 연출이 남아 있을 때 번호가 겹치지 않게 한다. */
    let effectId = 0

    const elapsed = (): number =>
      Math.round(spent + (runningSince === null ? 0 : clock() - runningSince))
    const stopClock = (): void => {
      spent = elapsed()
      runningSince = null
    }
    const say = (text: string) => ({ message: { id: get().message.id + 1, text } })
    const effectOf = (sound: SoundName, cell: number, units: number[] = [], swept: number[] = []) => ({
      effect: { id: ++effectId, sound, cell, units, swept } satisfies Effect,
    })

    const newQueue = (): SaveQueue => {
      const mine: SaveQueue = new SaveQueue(repository, status => {
        if (queue !== mine) return
        if (status === 'conflict') stopClock()
        const finished = status === 'saved' && get().phase === 'finishing' && !finishing
        set(finished ? { save: status, phase: 'completed' } : { save: status })
      })
      return mine
    }

    const snapshot = (): Snapshot => {
      const { board, memo, pin, hint } = get()
      return {
        version: 1,
        values: formatGrid(board.values),
        notes: [...board.notes],
        boardRevision: board.revision,
        memo,
        pin,
        hint: hint?.view ? { hintId: hint.view.hintId, stage: hint.view.stage } : null,
      }
    }
    const progress = (): Progress => {
      const { mistakes, hintsUsed, directReveals, usedNotes } = get()
      return { elapsedMs: elapsed(), mistakes, hintsUsed, directReveals, usedNotes }
    }
    const nextChange = (events: GameEvent[]): SessionChange => {
      savedElapsed = elapsed()
      const expectedRevision = saveRevision++
      return {
        sessionId: get().info!.id,
        expectedRevision,
        revision: saveRevision,
        snapshot: snapshot(),
        progress: progress(),
        events,
        updatedAt: now().toISOString(),
      }
    }
    /** 첫 입력이 있기 전에는 저장하지 않아 진행 중이던 판이 그대로 남는다. */
    const flushStart = (): void => {
      if (!unsaved) return
      queue.push({ kind: 'start', ...unsaved })
      unsaved = null
    }
    const saveTurn = (events: GameEvent[] = []): void => {
      if (!unsaved && get().info) queue.push({ kind: 'turn', change: nextChange(events) })
    }
    const saveTime = (): void => {
      if (elapsed() !== savedElapsed) saveTurn()
    }

    const canPlay = (): boolean => {
      const { info, phase, save } = get()
      return !!info && phase === 'playing' && save !== 'conflict'
    }

    const stamp = () => ({ seq: history.length + 1, at: elapsed() })

    const finish = (last: GameEvent): void => {
      const { info, board } = get()
      const { givens, solution, rules } = info!
      stopClock()
      const end: GameEvent = { ...stamp(), type: 'finish', localDate: localDateOf(now()) }
      history.push(end)
      const send = (): void => {
        const result: GameResult = { ring: [], knots: [], seals: sealsOf(progress(), recentMs ?? []) }
        try {
          Object.assign(result, analyzeGame({ givens, solution, events: history, rules }))
        } catch {
          // 분석에 실패해도 완주는 저장하고, 나이테는 고른 결로 그린다.
          result.ring = Array<number>(givens.filter(value => !value).length).fill(0)
        }
        set({ result, paceSamples: recentMs?.length ?? 0 })
        finishing = null
        queue.push({ kind: 'finish', change: nextChange([last, end]), result })
      }
      set({ phase: 'finishing', multi: [], board })
      if (recentMs) {
        send()
      } else {
        const { id } = info!
        finishing = recentLoading.then(() => {
          if (get().info?.id === id) send()
        })
      }
    }

    /** 보드를 바꾸는 기록. 숫자나 증명이 바뀌면 열어 둔 도움을 닫는다. */
    const record = (event: GameEvent, extra: Partial<GameState> = {}): void => {
      const { info, board: before } = get()
      const board = applyEvent(before, event)
      const logic =
        board.proofs !== before.proofs || board.values.some((v, cell) => v !== before.values[cell])
      if (logic) {
        logicRevision++
        helpToken++
      }
      history.push(event)
      set({ board, ...(logic ? CLOSED_HELP : {}), ...extra })
      flushStart()
      const { givens, rules } = info!
      if (!board.values.includes(0) && isSolved(givens, board.values, rules)) finish(event)
      else saveTurn([event])
    }

    /** 보드를 바꾸지 않는 기록(도움, 체크포인트) */
    const log = (event: GameEvent, extra: Partial<GameState> = {}): void => {
      history.push(event)
      set({ board: applyEvent(get().board, event), ...extra })
      flushStart()
      saveTurn([event])
    }

    const commit = (move: Move, extra: Partial<GameState> = {}): void => {
      const { info, mistakes, usedNotes, board } = get()
      const { kind, changes, mistake, proof, proofs } = move
      const { rules, givens } = info!
      const after = [...board.values]
      for (const c of changes) after[c.cell] = c.nextValue
      const placed = changes.filter(c => c.nextValue && c.nextValue !== c.prevValue).map(c => c.cell)

      const units = [...new Set(placed.flatMap(cell => rules.unitsOf[cell]!))].filter(
        unit => digitsOf(after, rules.units[unit]!) && !digitsOf(board.values, rules.units[unit]!),
      )
      const { showConflicts } = settings()
      const conflicts = showConflicts && placed.length > 0 ? conflictCells(after, rules) : null
      const conflicted = placed.some(cell => conflicts?.has(cell))
      const solved = !after.includes(0) && isSolved(givens, after, rules)
      const sound: SoundName = solved
        ? 'clear'
        : conflicted || (info!.checked && mistake)
          ? 'conflict'
          : units.length
            ? 'unit'
            : placed.length
              ? 'place'
              : kind === 'erase' || kind === 'fix' || kind === 'place'
                ? 'erase'
                : 'note'
      const origin = (kind === 'sweep' ? placed.at(-1) : placed[0]) ?? changes[0]?.cell ?? get().cursor
      const restored = kind === 'restore'

      record(
        {
          ...stamp(),
          type: 'change',
          kind,
          changes,
          ...(mistake ? { mistake: true as const } : {}),
          ...(proof ? { proof } : {}),
          ...(proofs ? { proofs: [...proofs] } : {}),
        },
        {
          mistakes: mistakes + (mistake ? 1 : 0),
          usedNotes: usedNotes || writesNotes(kind, changes),
          lastPlaced:
            placed.length === 1 && !restored
              ? { cell: placed[0]!, revision: board.revision + 1 }
              : null,
          ...(restored
            ? effectOf('erase', origin)
            : effectOf(sound, origin, units, kind === 'sweep' ? placed : [])),
          ...extra,
        },
      )
      if (!restored) {
        const parts = conflicted ? [t('store.conflict')] : []
        for (const unit of units) parts.push(t('store.unitDone', { unit: unitName(unit) }))
        if (parts.length) set(say(parts.join(t('list.separator'))))
      }
    }

    const act = (kind: ChangeKind, changes: CellChange[]): void => {
      if (!canPlay() || !changes.length) return
      const first = changes[0]!
      const mistake =
        kind === 'place' &&
        first.nextValue !== 0 &&
        first.nextValue !== get().info!.solution[first.cell]
      commit({ kind, changes, mistake })
    }

    const travel = (type: 'undo' | 'redo'): void => {
      const { board, cursor } = get()
      const move = board[type].at(-1)
      if (!canPlay() || !move) return
      const cell = move.changes[0]?.cell ?? cursor
      record(
        { ...stamp(), type },
        { cursor: cell, multi: [], shownDigit: 0, lastPlaced: null, ...effectOf('erase', cell) },
      )
      set(say(t(type === 'undo' ? 'store.undone' : 'store.redone')))
    }

    const place = (cell: number, digit: number): CellChange[] => {
      const { board, info } = get()
      return planPlace(board, info!.givens, cell, digit, settings().autoClearNotes, info!.rules)
    }
    /** 숫자 하나를 현재 모드로 한 칸에 적용한다. */
    const applyDigit = (cell: number, digit: number, asNote: boolean): void => {
      if (asNote) act('note', planNotes(get().board, [cell], digit))
      else act('place', place(cell, digit))
    }

    const blanksIn = (cells: number[]): number[] => {
      const { board } = get()
      return cells.filter(cell => !board.values[cell])
    }

    const coachBoard = (): CoachBoard => {
      const { info, board } = get()
      return {
        sessionId: info!.id,
        revision: logicRevision,
        givens: info!.givens,
        values: board.values,
        proofs: board.proofs,
        variant: info!.variant,
      }
    }
    const patchHint = (patch: Partial<HintState>): void => {
      const { hint } = get()
      if (hint) set({ hint: { ...hint, ...patch } })
    }
    /** 도움을 요청하고 기다린다. 그사이 보드가 바뀌거나 닫혔으면 null */
    const ask = async <T>(request: () => Promise<T>): Promise<T | null> => {
      const token = ++helpToken
      try {
        const reply = await request()
        return token === helpToken ? reply : null
      } catch {
        if (token === helpToken) {
          set({ hint: null, explain: null, wand: null, note: HELP_FAILED })
        }
        return null
      }
    }

    const openHint = async (): Promise<void> => {
      set({
        ...CLOSED_HELP,
        multi: [],
        hint: { view: null, picks: null, feedback: null, busy: true },
      })
      const reply = await ask(() => coach.open(coachBoard()))
      if (!reply) return
      if (reply.status === 'none') {
        set({ hint: null, note: reply.message, ...say(reply.message) })
        return
      }
      const { view } = reply
      // 스냅샷에 힌트가 함께 저장되도록 먼저 화면 상태를 바꾼다.
      set({
        hint: { view, picks: null, feedback: null, busy: false },
        ...say(view.title + t('list.stop') + view.message),
        ...effectOf('hint', view.focusCells[0] ?? get().cursor),
      })
      countHint(view.hintId)
    }

    /** 힌트나 마법봉으로 본 근거를 기록한다. 같은 근거를 다시 본 것은 세지 않는다. */
    const countHint = (hintId: string): void => {
      if (history.some(event => event.type === 'hint' && event.hintId === hintId)) saveTurn()
      else log({ ...stamp(), type: 'hint', hintId }, { hintsUsed: get().hintsUsed + 1 })
    }

    /** 근거를 찾아 답까지 확인한다. 보드는 아직 바꾸지 않는다. */
    const findStep = async (board: CoachBoard) => {
      const opened = await coach.open(board)
      if (opened.status === 'none') return opened
      const { hintId } = opened.view
      const view = await coach.show(hintId, 3)
      const reply = await coach.apply(hintId, board)
      if (!view || reply.status === 'stale') return { status: 'none' as const, message: HELP_FAILED }
      return { status: 'ok' as const, view, action: reply.action, message: reply.message }
    }

    /** 앱을 껐다 켰을 때 같은 보드에서 같은 근거가 나오면 보던 단계로 되돌린다. */
    const resumeHint = async (saved: NonNullable<Snapshot['hint']>): Promise<void> => {
      const reply = await ask(() => coach.open(coachBoard()))
      if (reply?.status !== 'ok' || reply.view.hintId !== saved.hintId) return
      const view =
        saved.stage === 1 ? reply.view : await ask(() => coach.show(saved.hintId, saved.stage))
      if (view) set({ hint: { view, picks: null, feedback: null, busy: false } })
    }

    const applyAction = (action: HintAction, message: string, direct: boolean): void => {
      const { board, info, directReveals } = get()
      const after: Partial<GameState> = {
        note: message,
        directReveals: directReveals + (direct ? 1 : 0),
      }
      if (action.kind === 'PLACE_DIGIT') {
        const { cell, digit } = action
        commit({ kind: 'hint', changes: place(cell, digit) }, { ...after, cursor: cell })
      } else if (action.kind === 'FIX_ERROR') {
        const { cell } = action
        const changes = planErase(board, info!.givens, [cell])
        commit({ kind: 'fix', changes }, { ...after, cursor: cell })
      } else {
        const { targets, proof } = action
        const changes = planEliminations(board, targets)
        commit({ kind: 'hint', changes, proof }, { ...after, eliminated: targets })
      }
      set(say(message))
    }

    const loadRecent = (info: GameInfo): void => {
      recentMs = null
      recentLoading = repository.getRecentResults(info.mode, info.difficulty, PACE_GAMES).then(
        list => {
          if (get().info?.id === info.id) recentMs = list.map(result => result.elapsedMs)
        },
        // 비교할 기록을 읽지 못해도 완주는 막지 않는다.
        () => {
          if (get().info?.id === info.id) recentMs = []
        },
      )
    }

    const begin = (state: Partial<GameState> & { info: GameInfo }, from: number): void => {
      queue = newQueue()
      spent = from
      savedElapsed = spent
      runningSince = clock()
      finishing = null
      logicRevision = 0
      helpToken++
      askedWhy = new Set()
      checkedRevision = -1
      anchor = { cell: 0, cursor: 0 }
      set({
        phase: 'playing',
        pauseReason: null,
        multi: [],
        shownDigit: 0,
        lastPlaced: null,
        effect: null,
        save: 'saved',
        result: null,
        paceSamples: 0,
        message: { id: 0, text: '' },
        ...CLOSED_HELP,
        ...state,
      })
      loadRecent(state.info)
    }

    /** 범위 선택을 시작한 칸과, 그 범위에서 커서가 있던 칸 */
    let anchor = { cell: 0, cursor: 0 }

    return {
      info: null,
      phase: 'playing',
      pauseReason: null,
      board: createBoard(Array<number>(81).fill(0)),
      cursor: 40,
      multi: [],
      shownDigit: 0,
      memo: false,
      pin: null,
      mistakes: 0,
      usedNotes: false,
      hintsUsed: 0,
      directReveals: 0,
      lastPlaced: null,
      effect: null,
      save: 'saved',
      message: { id: 0, text: '' },
      note: null,
      eliminated: [],
      hint: null,
      explain: null,
      wand: null,
      result: null,
      paceSamples: 0,

      startNew(puzzle, options) {
        const givens = parseGrid(puzzle.givens)!
        const rules = rulesFor(puzzle.variant)
        const exact = solveExact(givens, undefined, rules)
        const logical = solveLogically(givens, undefined, rules)
        if (exact.status !== 'unique' || logical.status !== 'solved' || !logical.rating) {
          throw new Error(`출제할 수 없는 문제입니다: ${puzzle.id}`)
        }
        const board = createBoard(givens)
        const { replaceId, ...slot } = options
        // 풀이 방식은 시작할 때 정한다. 도중에 바꿀 수 있으면 솔방울을 깎을지 정할 수 없다.
        const place = { ...slot, ...(settings().checkAnswers ? { checked: true as const } : {}) }
        const info: GameInfo = {
          id: newId(),
          puzzleId: puzzle.id,
          ...(puzzle.seed ? { seed: puzzle.seed } : {}),
          ...place,
          difficulty: puzzle.difficulty,
          givens,
          solution: exact.solution,
          rating: logical.rating,
          ...(puzzle.variant ? { variant: puzzle.variant } : {}),
          rules,
        }
        begin(
          {
            info,
            board,
            cursor: board.values.indexOf(0),
            memo: false,
            pin: null,
            mistakes: 0,
            usedNotes: false,
            hintsUsed: 0,
            directReveals: 0,
          },
          0,
        )
        saveRevision = 0
        history = []
        const startedAt = now().toISOString()
        unsaved = {
          replaceId,
          game: {
            id: info.id,
            activeSlot: slotOf(options),
            status: 'active',
            revision: 0,
            puzzleId: puzzle.id,
            generatorVersion: puzzle.version,
            ...(puzzle.seed ? { seed: puzzle.seed } : {}),
            ...place,
            difficulty: puzzle.difficulty,
            givens: puzzle.givens,
            ...(puzzle.variant ? { variant: puzzle.variant } : {}),
            rating: info.rating,
            snapshot: snapshot(),
            theme: settings().theme,
            startedAt,
            updatedAt: startedAt,
            ...progress(),
            elapsedMs: 0,
          },
        }
      },

      async open(id) {
        const session = await repository.loadSession(id)
        if (session?.game.status !== 'active') return 'missing'
        const { game, events } = session
        const givens = parseGrid(game.givens)
        const rules = rulesFor(game.variant)
        const exact = givens && solveExact(givens, undefined, rules)
        if (exact?.status !== 'unique') return 'damaged'
        // 기록을 처음부터 재생해 되돌리기까지 복원하고, 저장된 보드와 같은지 확인한다.
        let board: Board
        try {
          board = replayEvents(givens!, events)
        } catch {
          return 'damaged'
        }
        const { snapshot: saved } = game
        const intact =
          events.every((event, i) => event.seq === i + 1) &&
          formatGrid(board.values) === saved.values &&
          board.notes.every((mask, cell) => mask === saved.notes[cell])
        if (!intact) return 'damaged'

        const { mode, difficulty, dailyDate, track, technique, trailStep, seed, variant } = game
        const firstBlank = board.values.indexOf(0)
        begin(
          {
            info: {
              id: game.id,
              puzzleId: game.puzzleId,
              mode,
              difficulty,
              ...(seed ? { seed } : {}),
              ...(dailyDate ? { dailyDate, track } : {}),
              ...(technique ? { technique, trailStep } : {}),
              ...(game.checked ? { checked: true as const } : {}),
              ...(variant ? { variant } : {}),
              givens: givens!,
              solution: exact.solution,
              rating: game.rating,
              rules,
            },
            board,
            cursor: board.undo.at(-1)?.changes[0]?.cell ?? Math.max(0, firstBlank),
            memo: saved.memo,
            pin: saved.pin,
            mistakes: game.mistakes,
            usedNotes: game.usedNotes,
            hintsUsed: game.hintsUsed,
            directReveals: game.directReveals,
          },
          game.elapsedMs,
        )
        unsaved = null
        saveRevision = game.revision
        history = [...events]
        if (saved.hint) void resumeHint(saved.hint)
        return 'opened'
      },

      async leave() {
        const { info, phase } = get()
        if (!info) return true
        if (phase === 'playing') get().pause('user')
        if ((await get().settle()) === 'failed') return false
        if (get().info === info) {
          helpToken++
          set({ info: null, ...CLOSED_HELP, effect: null })
        }
        return true
      },

      elapsed,

      pause(reason) {
        if (get().phase !== 'playing') return
        stopClock()
        set({ phase: 'paused', pauseReason: reason })
        saveTime()
      },

      resume() {
        if (get().phase !== 'paused') return
        if (get().save !== 'conflict') runningSince = clock()
        set({ phase: 'playing', pauseReason: null })
      },

      heartbeat() {
        if (canPlay()) saveTime()
      },

      async settle() {
        await finishing
        return get().info ? queue.settle() : 'saved'
      },

      retrySave: () => queue.retry(),

      async reload() {
        const id = get().info?.id
        const result = id ? await get().open(id) : 'missing'
        if (result !== 'opened') set({ info: null })
        return result
      },

      inputDigit(digit, invert = false) {
        if (!canPlay()) return
        const { pin, multi, cursor, info, memo, board, explain, hint } = get()
        if (explain) {
          void get().askWhy(digit)
        } else if (hint?.picks) {
          get().togglePick(cursor, digit)
        } else if (pin !== null && !invert) {
          set({ pin: pin === digit ? 0 : digit, multi: [], shownDigit: 0 })
        } else if (multi.length) {
          act('note', planNotes(board, multi, digit))
        } else if (info!.givens[cursor]) {
          set({ shownDigit: digit })
        } else {
          applyDigit(cursor, digit, memo !== invert)
        }
      },

      applyPin() {
        const { pin, cursor, board, memo, explain, hint } = get()
        const value = board.values[cursor]
        // 이미 다른 숫자가 있는 칸은 고르기만 하고 바꾸지 않는다. 직접 도전과 질문 중에도 놓지 않는다.
        const free = !explain && !hint?.picks
        if (pin && free && canPlay() && (!value || value === pin)) applyDigit(cursor, pin, memo)
      },

      clickCell(cell) {
        const hadSelection = get().multi.length > 0
        get().setCursor(cell)
        if (!hadSelection) get().applyPin()
      },

      toggleCandidate(cell, digit) {
        if (get().info && !get().board.values[cell]) applyDigit(cell, digit, true)
      },

      putDigit(cell, digit) {
        const { info, memo } = get()
        if (info && !info.givens[cell]) applyDigit(cell, digit, memo)
      },

      erase() {
        const { board, info, multi, cursor } = get()
        if (info) act('erase', planErase(board, info.givens, multi.length ? multi : [cursor]))
      },

      fillNotes: () => act('autoNotes', planAutoNotes(get().board, get().info?.rules ?? CLASSIC)),
      undo: () => travel('undo'),
      redo: () => travel('redo'),

      toggleMemo() {
        if (!canPlay()) return
        const memo = !get().memo
        set({ memo, ...say(t(memo ? 'store.memoOn' : 'store.memoOff')) })
      },

      togglePin() {
        if (!canPlay()) return
        const pin = get().pin === null ? 0 : null
        set({ pin, multi: [], ...say(t(pin === null ? 'store.pinOff' : 'store.pinOn')) })
      },

      async requestHint() {
        const { hint } = get()
        if (!canPlay() || hint?.busy) return
        if (!hint?.view) await openHint()
        else if (hint.view.stage < 3) await get().showHintStage((hint.view.stage + 1) as 2 | 3)
      },

      async showHintStage(stage) {
        const { hint } = get()
        if (!canPlay() || !hint?.view || hint.busy || hint.view.stage === stage) return
        patchHint({ busy: true, picks: null, feedback: null })
        const { hintId } = hint.view
        const view = await ask(() => coach.show(hintId, stage))
        if (!view) {
          // Worker가 다시 시작되면 열어 둔 힌트를 모른다. 처음부터 다시 열게 한다.
          if (get().hint?.view?.hintId === hintId) set({ hint: null })
          return
        }
        set({
          hint: { view, picks: null, feedback: null, busy: false },
          ...say(view.title + t('list.stop') + view.message),
          ...effectOf('hint', view.focusCells[0] ?? get().cursor),
        })
        saveTurn()
      },

      closeHint() {
        const { hint } = get()
        helpToken++
        if (hint?.picks) {
          patchHint({ picks: null, feedback: null, busy: false })
          return
        }
        set(CLOSED_HELP)
        if (hint?.view) saveTurn()
      },

      startChallenge() {
        const { hint } = get()
        if (!canPlay() || !hint?.view?.cands || hint.busy) return
        set({ hint: { ...hint, picks: [], feedback: null }, multi: [] })
      },

      togglePick(cell, digit) {
        const { hint } = get()
        const bit = 1 << (digit - 1)
        if (!canPlay() || !hint?.picks || hint.busy || !(hint.view!.cands![cell]! & bit)) return
        const mask = (hint.picks.find(pick => pick.cell === cell)?.mask ?? 0) ^ bit
        const others = hint.picks.filter(pick => pick.cell !== cell)
        const picks: Elimination[] = mask ? [...others, { cell, mask }] : others
        patchHint({ picks, feedback: null })
      },

      async submitChallenge() {
        const { hint } = get()
        if (!canPlay() || !hint?.picks?.length || hint.busy) return
        const { picks, view } = hint
        patchHint({ busy: true })
        const reply = await ask(() => coach.attempt(view!.hintId, coachBoard(), picks))
        if (!reply) return
        if (reply.status === 'stale') set({ hint: null })
        else if (reply.status === 'correct') applyAction(reply.action, reply.message, false)
        else {
          patchHint({ busy: false, feedback: reply.message })
          set(say(reply.message))
        }
      },

      async applyHint() {
        const { hint } = get()
        if (!canPlay() || hint?.view?.stage !== 3 || hint.busy) return
        patchHint({ busy: true })
        const { hintId } = hint.view
        const reply = await ask(() => coach.apply(hintId, coachBoard()))
        if (!reply) return
        if (reply.status === 'stale') set({ hint: null })
        else applyAction(reply.action, reply.message, true)
      },

      async useWand() {
        const { wand } = get()
        if (!canPlay()) return
        if (wand) {
          // 찾는 동안 누른 것은 무시한다.
          if (wand.found) applyAction(wand.found.action, wand.found.message, true)
          return
        }
        set({ ...CLOSED_HELP, multi: [], wand: { found: null } })
        const reply = await ask(() => findStep(coachBoard()))
        if (!reply) return
        if (reply.status === 'none') {
          set({ wand: null, note: reply.message, ...say(reply.message) })
          return
        }
        const { view, action, message } = reply
        const cell = action.kind === 'ELIMINATE_NOTES' ? action.targets[0]!.cell : action.cell
        set({ wand: { found: { view, action, message } }, ...effectOf('hint', cell) })
        countHint(view.hintId)
      },

      toggleExplain() {
        if (!canPlay()) return
        const { explain, cursor } = get()
        helpToken++
        set({ ...CLOSED_HELP, multi: [], explain: explain ? null : { cell: cursor, reply: null } })
      },

      async askWhy(digit) {
        if (!canPlay()) return
        const { cursor: cell } = get()
        const reply = await ask(() => coach.explain(coachBoard(), cell, digit))
        if (!reply || !get().explain) return
        set({ explain: { cell, reply }, ...say(reply.message), ...effectOf('hint', cell) })
        // 이미 채운 칸을 물으면 알려 준 것이 없으므로 세지 않는다. 같은 보드에서 같은 것은 한 번만 센다.
        if (get().board.values[cell]) return
        const key = `${logicRevision}:${cell}:${digit}`
        if (askedWhy.has(key)) return
        askedWhy.add(key)
        log({ ...stamp(), type: 'explain', cell, digit }, { hintsUsed: get().hintsUsed + 1 })
      },

      finishSweep() {
        if (!canPlay()) return
        const { board, info, hintsUsed } = get()
        const { solution, rules } = info!
        const left = board.values.filter(value => !value).length
        if (!left || left > SWEEP_MAX) return
        if (board.values.some((value, cell) => value && value !== solution[cell])) {
          const text = t('store.sweepWrong')
          if (checkedRevision !== board.revision) {
            log({ ...stamp(), type: 'check' }, { hintsUsed: hintsUsed + 1 })
          }
          checkedRevision = get().board.revision
          set({ ...CLOSED_HELP, note: text, ...say(text) })
          return
        }
        const order = sweepOrder(board.values, rules)
        if (!order) {
          const text = t('store.sweepUnready')
          set({ ...CLOSED_HELP, note: text, ...say(text) })
          return
        }
        commit({ kind: 'sweep', changes: planSweep(board, order) })
      },

      saveCheckpoint(name) {
        if (!canPlay()) return
        const text = name.trim().slice(0, 30)
        if (!text) return
        log(
          { ...stamp(), type: 'checkpoint', name: text },
          say(t('store.checkpointSaved', { name: text })),
        )
      },

      restoreCheckpoint(id) {
        const { board } = get()
        const checkpoint = board.checkpoints.find(point => point.id === id)
        if (!canPlay() || !checkpoint) return
        const changes = planRestore(board, checkpoint)
        if (!changes.length) {
          set(say(t('store.checkpointSame')))
          return
        }
        commit({ kind: 'restore', changes, proofs: checkpoint.proofs }, { multi: [] })
        set(say(t('store.checkpointBack', { name: checkpoint.name })))
      },

      setCursor(cell) {
        anchor = { cell, cursor: cell }
        const { explain } = get()
        set({
          cursor: cell,
          multi: [],
          shownDigit: 0,
          ...(explain && explain.cell !== cell ? { explain: { cell, reply: null } } : {}),
        })
      },

      moveCursor(rows, cols, extend) {
        const { cursor } = get()
        const r = rowOf(cursor) + rows
        const c = colOf(cursor) + cols
        if (!extend) {
          get().setCursor(((r + 9) % 9) * 9 + ((c + 9) % 9))
          return
        }
        // 되돌리기처럼 범위 선택이 아닌 동작으로 커서가 옮겨 갔으면 그 칸에서 새로 시작한다.
        const from = anchor.cursor === cursor ? anchor.cell : cursor
        const clamp = (x: number): number => Math.min(8, Math.max(0, x))
        get().selectRange(from, clamp(r) * 9 + clamp(c))
      },

      selectRange(from, to) {
        const [top, bottom] = [rowOf(from), rowOf(to)].sort((a, b) => a - b) as [number, number]
        const [left, right] = [colOf(from), colOf(to)].sort((a, b) => a - b) as [number, number]
        const cells: number[] = []
        for (let r = top; r <= bottom; r++) for (let c = left; c <= right; c++) cells.push(r * 9 + c)
        const blanks = blanksIn(cells)
        anchor = { cell: from, cursor: to }
        set({ cursor: to, multi: blanks.length > 1 ? blanks : [], shownDigit: 0 })
      },

      toggleSelected(cell) {
        const { multi, cursor } = get()
        const base = multi.length ? multi : blanksIn([cursor])
        const next = base.includes(cell)
          ? base.filter(other => other !== cell)
          : [...base, ...blanksIn([cell])]
        if (next.length > 1) set({ cursor: cell, multi: next, shownDigit: 0 })
        else get().setCursor(next[0] ?? cell)
      },

      clearSelection: () => get().setCursor(get().cursor),
    }
  })
}
