import { digitToBit } from '../engine/bitmask.ts'
import { legalCandidates } from '../engine/board.ts'
import { CLASSIC, type Rules } from '../engine/topology.ts'
import type { SolveStep, TechniqueCode } from '../engine/types.ts'

/** 한 칸의 변경. 한 동작은 여러 칸을 바꿀 수 있고 언제나 함께 되돌린다. */
export interface CellChange {
  cell: number
  prevValue: number
  nextValue: number
  prevNotes: number
  nextNotes: number
}

export type ChangeKind =
  | 'place'
  | 'erase'
  | 'note'
  | 'autoNotes'
  /** 힌트의 직접 도전이나 4단계로 반영한 숫자와 소거 */
  | 'hint'
  /** 힌트로 잘못 놓은 숫자를 지웠다 */
  | 'fix'
  /** 한 번에 마무리. changes는 채워지는 순서다 */
  | 'sweep'
  /** 체크포인트로 돌아갔다 */
  | 'restore'

/** 시간순 입력 기록. at은 일시정지를 뺀 경과 시간(ms), seq는 1부터 연속이다. */
export type GameEvent = { seq: number; at: number } & (
  | {
      type: 'change'
      kind: ChangeKind
      changes: CellChange[]
      mistake?: true
      /** 이 동작으로 증명한 소거. 논리 후보에 누적된다 */
      proof?: SolveStep
      /** 체크포인트로 돌아갈 때 증명 목록 전체를 바꾼다 */
      proofs?: SolveStep[]
    }
  | { type: 'undo' }
  | { type: 'redo' }
  /** 힌트를 처음 열었다. 같은 힌트를 다시 열거나 단계를 옮기는 것은 남기지 않는다 */
  | { type: 'hint'; hintId: string; technique?: TechniqueCode }
  /** 이 후보가 불가능한 이유를 물었다 */
  | { type: 'explain'; cell: number; digit: number }
  /** 한 번에 마무리에서 맞지 않는 칸이 있다고 알렸다 */
  | { type: 'check' }
  /** 지금 보드에 이름을 붙여 보관했다. id는 seq와 같다 */
  | { type: 'checkpoint'; name: string }
  /** 완주 당시의 현지 날짜 YYYY-MM-DD */
  | { type: 'finish'; localDate: string }
)

/** 되돌리기 한 번의 단위 */
export interface Move {
  changes: CellChange[]
  prevProofs: readonly SolveStep[]
  nextProofs: readonly SolveStep[]
}

export interface Checkpoint {
  /** 보관한 기록의 seq */
  id: number
  name: string
  at: number
  values: readonly number[]
  notes: readonly number[]
  proofs: readonly SolveStep[]
}

export interface Board {
  values: number[]
  notes: number[]
  /** 지금 있는 숫자를 놓은 시각. 초기 숫자와 빈칸은 null */
  placedAt: (number | null)[]
  /** 증명한 소거. 근거가 더는 성립하지 않는 것도 남아 있을 수 있다 */
  proofs: readonly SolveStep[]
  checkpoints: readonly Checkpoint[]
  undo: readonly Move[]
  redo: readonly Move[]
  /** 보드가 바뀔 때만 증가한다 */
  revision: number
}

export const createBoard = (givens: readonly number[]): Board => ({
  values: [...givens],
  notes: Array<number>(81).fill(0),
  placedAt: Array<number | null>(81).fill(null),
  proofs: [],
  checkpoints: [],
  undo: [],
  redo: [],
  revision: 0,
})

const change = (board: Board, cell: number, nextValue: number, nextNotes: number): CellChange => ({
  cell,
  prevValue: board.values[cell]!,
  nextValue,
  prevNotes: board.notes[cell]!,
  nextNotes,
})

const changed = (c: CellChange): boolean =>
  c.prevValue !== c.nextValue || c.prevNotes !== c.nextNotes

/** 숫자를 놓는다. 같은 숫자를 다시 놓으면 지운다. 바뀌는 것이 없으면 빈 배열. */
export function planPlace(
  board: Board,
  givens: readonly number[],
  cell: number,
  digit: number,
  clearPeerNotes: boolean,
  rules: Rules = CLASSIC,
): CellChange[] {
  if (givens[cell]) return []
  if (board.values[cell] === digit) return [change(board, cell, 0, 0)]
  const changes = [change(board, cell, digit, 0)]
  if (clearPeerNotes) {
    const bit = digitToBit(digit)
    for (const peer of rules.peers[cell]!) {
      const notes = board.notes[peer]!
      if (notes & bit) changes.push(change(board, peer, board.values[peer]!, notes & ~bit))
    }
  }
  return changes
}

export function planErase(
  board: Board,
  givens: readonly number[],
  cells: readonly number[],
): CellChange[] {
  return cells
    .filter(cell => !givens[cell])
    .map(cell => change(board, cell, 0, 0))
    .filter(changed)
}

/** 하나라도 빠진 칸이 있으면 모두에 추가하고, 모두 있으면 모두에서 지운다. */
export function planNotes(board: Board, cells: readonly number[], digit: number): CellChange[] {
  const bit = digitToBit(digit)
  const blanks = cells.filter(cell => !board.values[cell])
  const remove = blanks.every(cell => board.notes[cell]! & bit)
  return blanks
    .map(cell => change(board, cell, 0, remove ? board.notes[cell]! & ~bit : board.notes[cell]! | bit))
    .filter(changed)
}

/** 모든 빈칸의 메모를 현재 허용 후보로 바꾼다. */
export function planAutoNotes(board: Board, rules: Rules = CLASSIC): CellChange[] {
  return legalCandidates(board.values, rules)
    .flatMap((mask, cell) => (board.values[cell] ? [] : [change(board, cell, 0, mask)]))
    .filter(changed)
}

/** 소거를 메모에 반영한다. 메모가 없는 칸은 바뀌지 않지만 소거 근거는 따로 남는다. */
export function planEliminations(
  board: Board,
  targets: readonly { cell: number; mask: number }[],
): CellChange[] {
  return targets
    .filter(({ cell }) => !board.values[cell])
    .map(({ cell, mask }) => change(board, cell, 0, board.notes[cell]! & ~mask))
    .filter(changed)
}

/** 남은 칸을 정해진 순서로 한꺼번에 채운다. */
export const planSweep = (
  board: Board,
  steps: readonly { cell: number; digit: number }[],
): CellChange[] => steps.map(({ cell, digit }) => change(board, cell, digit, 0))

/** 보관한 상태로 돌아가는 변경 */
export function planRestore(board: Board, checkpoint: Checkpoint): CellChange[] {
  return board.values
    .map((_, cell) => change(board, cell, checkpoint.values[cell]!, checkpoint.notes[cell]!))
    .filter(changed)
}

/** 기록 하나를 보드에 반영한다. 저장된 기록을 재생할 때도 같은 함수를 쓴다. */
export function applyEvent(board: Board, event: GameEvent): Board {
  if (event.type === 'checkpoint') {
    const { values, notes, proofs } = board
    const checkpoint: Checkpoint = {
      id: event.seq,
      name: event.name,
      at: event.at,
      values,
      notes,
      proofs,
    }
    return { ...board, checkpoints: [...board.checkpoints, checkpoint] }
  }
  // 도움과 완주 기록은 보드를 바꾸지 않는다.
  if (event.type !== 'change' && event.type !== 'undo' && event.type !== 'redo') return board
  const values = [...board.values]
  const notes = [...board.notes]
  const placedAt = [...board.placedAt]
  const write = (changes: readonly CellChange[], back: boolean): void => {
    for (const c of changes) {
      const value = back ? c.prevValue : c.nextValue
      if (values[c.cell] !== value) placedAt[c.cell] = value ? event.at : null
      values[c.cell] = value
      notes[c.cell] = back ? c.prevNotes : c.nextNotes
    }
  }
  let { undo, redo, proofs } = board
  if (event.type === 'change') {
    const nextProofs = event.proofs ?? (event.proof ? [...proofs, event.proof] : proofs)
    write(event.changes, false)
    undo = [...undo, { changes: event.changes, prevProofs: proofs, nextProofs }]
    redo = []
    proofs = nextProofs
  } else if (event.type === 'undo') {
    const last = undo.at(-1)
    if (!last) throw new Error('되돌릴 동작이 없는 기록입니다')
    write([...last.changes].reverse(), true)
    undo = undo.slice(0, -1)
    redo = [...redo, last]
    proofs = last.prevProofs
  } else {
    const last = redo.at(-1)
    if (!last) throw new Error('다시 실행할 동작이 없는 기록입니다')
    write(last.changes, false)
    redo = redo.slice(0, -1)
    undo = [...undo, last]
    proofs = last.nextProofs
  }
  return { ...board, values, notes, placedAt, proofs, undo, redo, revision: board.revision + 1 }
}

export const replayEvents = (givens: readonly number[], events: readonly GameEvent[]): Board =>
  events.reduce(applyEvent, createBoard(givens))

/** 사용자가 메모를 직접 쓴 기록인지. 숫자를 놓을 때 함께 지워진 메모는 해당하지 않는다. */
export const writesNotes = (kind: ChangeKind, changes: readonly CellChange[]): boolean =>
  (kind === 'note' || kind === 'autoNotes') && changes.some(c => c.nextNotes & ~c.prevNotes)
