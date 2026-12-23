import { describe, expect, it } from 'vitest'
import { PUZZLES } from '../../src/data/puzzles.ts'
import { digitToBit } from '../../src/engine/bitmask.ts'
import { legalCandidates, parseGrid } from '../../src/engine/board.ts'
import { PEERS } from '../../src/engine/topology.ts'
import {
  applyEvent,
  type Board,
  type CellChange,
  type ChangeKind,
  createBoard,
  type GameEvent,
  planAutoNotes,
  planErase,
  planNotes,
  planPlace,
  replayEvents,
  writesNotes,
} from '../../src/state/gameModel.ts'

const EMPTY = Array<number>(81).fill(0)

/** 스토어 없이 기록을 쌓으며 보드를 바꾼다. */
class Game {
  board: Board
  events: GameEvent[] = []
  constructor(readonly givens: number[]) {
    this.board = createBoard(givens)
  }
  private add(event: GameEvent): void {
    this.board = applyEvent(this.board, event)
    this.events.push(event)
  }
  do(kind: ChangeKind, changes: CellChange[]): void {
    if (!changes.length) return
    const seq = this.events.length + 1
    this.add({ seq, at: seq * 1000, type: 'change', kind, changes })
  }
  travel(type: 'undo' | 'redo'): void {
    const seq = this.events.length + 1
    if (this.board[type].length) this.add({ seq, at: seq * 1000, type })
  }
}

const picture = ({ values, notes }: Board) => ({ values, notes })

/** 테스트용 고정 시드 난수(mulberry32) */
function random(seed: number): () => number {
  let state = seed
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('TC-UNIT-09 가역성', () => {
  it('숫자 하나로 지워진 피어 5곳의 메모를 한 번에 복원한다', () => {
    const game = new Game(EMPTY)
    const peers = [PEERS[40]![0]!, PEERS[40]![5]!, PEERS[40]![9]!, PEERS[40]![13]!, PEERS[40]![19]!]
    const outsider = 0
    expect(PEERS[40]).not.toContain(outsider)
    game.do('note', planNotes(game.board, [...peers, outsider], 7))
    game.do('note', planNotes(game.board, peers, 2))
    game.do('note', planNotes(game.board, [40], 7))
    const before = picture(game.board)

    game.do('place', planPlace(game.board, EMPTY, 40, 7, true))
    expect(game.board.values[40]).toBe(7)
    expect(game.board.notes[40]).toBe(0)
    for (const peer of peers) expect(game.board.notes[peer]).toBe(digitToBit(2))
    expect(game.board.notes[outsider]).toBe(digitToBit(7))

    game.travel('undo')
    expect(picture(game.board)).toEqual(before)
    game.travel('redo')
    expect(game.board.values[40]).toBe(7)
    for (const peer of peers) expect(game.board.notes[peer]).toBe(digitToBit(2))
  })

  it('여러 칸 메모는 하나라도 빠졌으면 모두 추가하고, 모두 있으면 모두 지우며, 한 번에 되돌린다', () => {
    const game = new Game(EMPTY)
    game.do('note', planNotes(game.board, [1], 5))
    game.do('note', planNotes(game.board, [0, 1, 2], 5))
    expect(game.board.notes.slice(0, 3)).toEqual([16, 16, 16])
    game.do('note', planNotes(game.board, [0, 1, 2], 5))
    expect(game.board.notes.slice(0, 3)).toEqual([0, 0, 0])
    game.travel('undo')
    expect(game.board.notes.slice(0, 3)).toEqual([16, 16, 16])
    game.travel('undo')
    expect(game.board.notes.slice(0, 3)).toEqual([0, 16, 0])
  })

  it('되돌린 뒤 새로 두면 이전 다시 실행이 사라진다', () => {
    const game = new Game(EMPTY)
    game.do('place', planPlace(game.board, EMPTY, 0, 1, true))
    game.do('place', planPlace(game.board, EMPTY, 1, 2, true))
    game.travel('undo')
    expect(game.board.redo).toHaveLength(1)
    game.do('place', planPlace(game.board, EMPTY, 1, 3, true))
    expect(game.board.redo).toHaveLength(0)
    game.travel('redo')
    expect(game.board.values.slice(0, 2)).toEqual([1, 3])
  })

  it('2,000동작 뒤 전체 되돌리기와 다시 실행이 정확히 맞고, 저장한 기록을 재생해도 같다', () => {
    const givens = parseGrid(PUZZLES.find(p => p.difficulty === 'expert')!.givens)!
    const game = new Game(givens)
    const next = random(20261223)
    const pick = (n: number): number => Math.floor(next() * n)
    const seen = new Set<string>()
    let actions = 0
    while (actions < 2000) {
      const before = game.events.length
      const { board } = game
      const roll = next()
      const digit = pick(9) + 1
      const cell = pick(81)
      if (roll < 0.35) game.do('place', planPlace(board, givens, cell, digit, next() < 0.8))
      else if (roll < 0.45) game.do('erase', planErase(board, givens, [cell, pick(81), pick(81)]))
      else if (roll < 0.6) game.do('note', planNotes(board, [cell], digit))
      else if (roll < 0.75) {
        game.do('note', planNotes(board, Array.from({ length: 6 }, () => pick(81)), digit))
      } else if (roll < 0.78) game.do('autoNotes', planAutoNotes(board))
      else if (roll < 0.92) game.travel('undo')
      else game.travel('redo')
      if (game.events.length === before) continue
      actions++
      const event = game.events.at(-1)!
      seen.add(event.type === 'change' ? event.kind : event.type)
      givens.forEach((given, i) => {
        if (given) expect(game.board.values[i]).toBe(given)
      })
    }
    expect([...seen].sort()).toEqual(['autoNotes', 'erase', 'note', 'place', 'redo', 'undo'])
    const last = game.board
    const events = JSON.parse(JSON.stringify(game.events)) as GameEvent[]
    expect(replayEvents(givens, events)).toEqual(last)

    while (game.board.redo.length) game.travel('redo')
    const newest = game.board
    const steps = newest.undo.length
    expect(steps).toBeGreaterThan(100)
    while (game.board.undo.length) game.travel('undo')
    expect(picture(game.board)).toEqual({ values: givens, notes: EMPTY })
    expect(game.board.redo).toHaveLength(steps)
    while (game.board.redo.length) game.travel('redo')
    expect(picture(game.board)).toEqual(picture(newest))
    expect(game.board.undo).toEqual(newest.undo)
  })
})

describe('변경 계산', () => {
  const givens = EMPTY.map((_, cell) => (cell === 0 ? 5 : 0))

  it('초기 숫자는 어떤 동작으로도 바뀌지 않는다', () => {
    const board = createBoard(givens)
    expect(planPlace(board, givens, 0, 3, true)).toEqual([])
    expect(planPlace(board, givens, 0, 5, true)).toEqual([])
    expect(planErase(board, givens, [0])).toEqual([])
    expect(planNotes(board, [0], 3)).toEqual([])
    expect(planAutoNotes(board).some(change => change.cell === 0)).toBe(false)
  })

  it('같은 숫자를 다시 놓으면 지우고, 다른 숫자는 바꾼다', () => {
    const game = new Game(givens)
    game.do('place', planPlace(game.board, givens, 8, 4, true))
    game.do('place', planPlace(game.board, givens, 8, 6, true))
    expect(game.board.values[8]).toBe(6)
    game.do('place', planPlace(game.board, givens, 8, 6, true))
    expect(game.board.values[8]).toBe(0)
  })

  it('자동 메모는 모든 빈칸을 허용 후보로 바꾸고, 이미 같으면 변경이 없다', () => {
    const game = new Game(givens)
    game.do('note', planNotes(game.board, [1], 5))
    game.do('autoNotes', planAutoNotes(game.board))
    expect(game.board.notes).toEqual(legalCandidates(game.board.values))
    expect(planAutoNotes(game.board)).toEqual([])
  })

  it('숫자를 놓은 시각은 지금 있는 숫자를 마지막으로 놓은 때다', () => {
    const game = new Game(givens)
    game.do('place', planPlace(game.board, givens, 8, 4, true))
    expect(game.board.placedAt[8]).toBe(1000)
    game.do('note', planNotes(game.board, [10], 1))
    expect(game.board.placedAt[8]).toBe(1000)
    game.do('erase', planErase(game.board, givens, [8]))
    expect(game.board.placedAt[8]).toBeNull()
    game.do('place', planPlace(game.board, givens, 8, 4, true))
    expect(game.board.placedAt[8]).toBe(4000)
    expect(game.board.placedAt[0]).toBeNull()
  })

  it('메모를 직접 쓴 동작만 메모 사용으로 본다', () => {
    const board = createBoard(EMPTY)
    const add = planNotes(board, [0], 3)
    expect(writesNotes('note', add)).toBe(true)
    const noted = applyEvent(board, { seq: 1, at: 0, type: 'change', kind: 'note', changes: add })
    expect(writesNotes('note', planNotes(noted, [0], 3))).toBe(false)
    expect(writesNotes('place', planPlace(noted, EMPTY, 1, 3, true))).toBe(false)
    expect(writesNotes('autoNotes', planAutoNotes(board))).toBe(true)
  })

  it('되돌릴 것이 없는데 되돌린 기록은 잘못된 기록이다', () => {
    expect(() => replayEvents(EMPTY, [{ seq: 1, at: 0, type: 'undo' }])).toThrow()
    expect(() => replayEvents(EMPTY, [{ seq: 1, at: 0, type: 'redo' }])).toThrow()
  })
})
