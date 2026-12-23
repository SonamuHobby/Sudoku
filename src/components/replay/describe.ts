import { digitsFromMask } from '../../engine/bitmask.ts'
import { josa } from '../../engine/explain.ts'
import { techniqueOf } from '../../engine/techniques/index.ts'
import type { SolveStep } from '../../engine/types.ts'
import type { Board, CellChange, GameEvent } from '../../state/gameModel.ts'
import { cellName } from '../common/text.ts'

const placedCells = (changes: readonly CellChange[]): CellChange[] =>
  changes.filter(c => c.nextValue && c.nextValue !== c.prevValue)

const digitsText = (mask: number): string => {
  const digits = digitsFromMask(mask)
  return josa(digits.join(', '), '을', '를')
}

/** 한 동작이 보드에 한 일. 여러 칸이면 칸 수로 줄여 적는다. */
function changeText(changes: readonly CellChange[]): string {
  const placed = placedCells(changes)
  if (placed.length === 1) {
    const { cell, nextValue } = placed[0]!
    return `${cellName(cell)}에 ${josa(nextValue, '을', '를')} 놓았습니다.`
  }
  if (placed.length) return `${placed.length}칸에 숫자를 놓았습니다.`
  const erased = changes.filter(c => c.prevValue && !c.nextValue)
  if (erased.length === 1) {
    const { cell, prevValue } = erased[0]!
    return `${cellName(cell)}의 ${josa(prevValue, '을', '를')} 지웠습니다.`
  }
  if (erased.length) return `${erased.length}칸의 숫자를 지웠습니다.`
  return noteText(changes)
}

function noteText(changes: readonly CellChange[]): string {
  const [first] = changes
  if (!first) return '메모는 바뀌지 않았습니다.'
  const added = first.nextNotes & ~first.prevNotes
  const removed = first.prevNotes & ~first.nextNotes
  const where = changes.length === 1 ? cellName(first.cell) : `${changes.length}칸`
  return added
    ? `${where}에 메모 ${digitsText(added)} 적었습니다.`
    : `${where}에서 메모 ${digitsText(removed)} 지웠습니다.`
}

export interface Moment {
  text: string
  /** 덧붙이는 사실 */
  detail?: string
  /** 바뀐 칸. 여러 칸이면 첫 칸 */
  cell?: number
  placed?: number
}

/** 기록 하나를 글로 옮긴다. before는 이 기록을 반영하기 직전의 보드다. */
export function describeEvent(event: GameEvent, before: Board): Moment {
  if (event.type === 'undo' || event.type === 'redo') {
    const move = (event.type === 'undo' ? before.undo : before.redo).at(-1)
    const changes = move?.changes ?? []
    const moment = { text: changeText(changes), cell: changes[0]?.cell }
    return event.type === 'undo'
      ? { ...moment, text: '되돌렸습니다.', detail: `되돌린 동작: ${moment.text}` }
      : { ...moment, text: '되돌린 동작을 다시 실행했습니다.', detail: moment.text }
  }
  if (event.type === 'change') {
    const { kind, changes, mistake, proof } = event
    const placed = placedCells(changes)
    const moment: Moment = {
      text: changeText(changes),
      cell: changes[0]?.cell,
      ...(placed.length === 1 && { placed: placed[0]!.cell }),
      ...(mistake && { detail: '답과 다른 숫자였습니다.' }),
    }
    switch (kind) {
      case 'autoNotes':
        return { text: `빈칸 ${changes.length}곳의 메모를 한꺼번에 채웠습니다.` }
      case 'sweep':
        return { text: `남은 ${changes.length}칸을 한 번에 마무리했습니다.` }
      case 'restore':
        return { text: '보관해 둔 보드로 돌아갔습니다.' }
      case 'fix':
        return { ...moment, detail: '힌트가 답과 다르다고 알려 준 숫자입니다.' }
      case 'hint':
        return proof
          ? { ...moment, ...proofText(proof) }
          : { ...moment, detail: '힌트에서 바로 채웠습니다.' }
      default:
        return moment
    }
  }
  if (event.type === 'hint') {
    const name = event.technique && techniqueOf(event.technique).name
    return { text: name ? `힌트를 열었습니다. ${name}의 힌트였습니다.` : '힌트를 열었습니다.' }
  }
  if (event.type === 'explain') {
    const { cell, digit } = event
    return {
      text: `${cellName(cell)}에 ${josa(digit, '이', '가')} 들어갈 수 있는지 물었습니다.`,
      cell,
    }
  }
  if (event.type === 'check') {
    return { text: '한 번에 마무리를 눌렀고, 맞지 않는 칸이 있다는 안내를 받았습니다.' }
  }
  if (event.type === 'checkpoint') return { text: `지금 보드를 ‘${event.name}’ 이름으로 보관했습니다.` }
  return { text: '마지막 칸을 채워 완주했습니다.' }
}

/** 메모가 없으면 소거해도 보드가 바뀌지 않으므로 무엇을 지웠는지 근거에서 적는다. */
function proofText({ technique, eliminations }: SolveStep): Pick<Moment, 'text' | 'detail'> {
  const cells = eliminations.map(({ cell }) => cell)
  const mask = eliminations.reduce((all, one) => all | one.mask, 0)
  const where = cells.length === 1 ? cellName(cells[0]!) : `${cells.length}칸`
  return {
    text: `${where}에서 후보 ${digitsText(mask)} 지웠습니다.`,
    detail: `${techniqueOf(technique).name}의 힌트를 보고 지웠습니다.`,
  }
}

/** 근거 칸 모두에 그 숫자가 후보로 있을 때만 숫자를 따로 표시한다. */
export const sharedDigits = (
  cells: readonly number[],
  digits: number,
  cands: readonly number[],
): number => (cells.every(cell => (cands[cell]! & digits) === digits) ? digits : 0)
