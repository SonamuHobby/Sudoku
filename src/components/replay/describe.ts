import { digitsFromMask } from '../../engine/bitmask.ts'
import { techniqueOf } from '../../engine/techniques/index.ts'
import type { SolveStep } from '../../engine/types.ts'
import { t } from '../../i18n/index.ts'
import type { Board, CellChange, GameEvent } from '../../state/gameModel.ts'
import { cellName } from '../common/text.ts'

const placedCells = (changes: readonly CellChange[]): CellChange[] =>
  changes.filter(c => c.nextValue && c.nextValue !== c.prevValue)

const digitsText = (mask: number): string => digitsFromMask(mask).join(t('list.separator'))

/** 한 동작이 보드에 한 일. 여러 칸이면 칸 수로 줄여 적는다. */
function changeText(changes: readonly CellChange[]): string {
  const placed = placedCells(changes)
  if (placed.length === 1) {
    const { cell, nextValue } = placed[0]!
    return t('replay.event.placed', { cell: cellName(cell), digit: nextValue })
  }
  if (placed.length) return t('replay.event.placedMany', { count: placed.length })
  const erased = changes.filter(c => c.prevValue && !c.nextValue)
  if (erased.length === 1) {
    const { cell, prevValue } = erased[0]!
    return t('replay.event.erased', { cell: cellName(cell), digit: prevValue })
  }
  if (erased.length) return t('replay.event.erasedMany', { count: erased.length })
  return noteText(changes)
}

function noteText(changes: readonly CellChange[]): string {
  const [first] = changes
  if (!first) return t('replay.event.noteSame')
  const added = first.nextNotes & ~first.prevNotes
  const removed = first.prevNotes & ~first.nextNotes
  const digits = digitsText(added || removed)
  if (changes.length === 1) {
    const cell = cellName(first.cell)
    return t(added ? 'replay.event.noteAdded' : 'replay.event.noteErased', { cell, digits })
  }
  const count = changes.length
  return t(added ? 'replay.event.noteAddedMany' : 'replay.event.noteErasedMany', { count, digits })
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
      ? {
          ...moment,
          text: t('replay.event.undo'),
          detail: t('replay.event.undone', { action: moment.text }),
        }
      : { ...moment, text: t('replay.event.redo'), detail: moment.text }
  }
  if (event.type === 'change') {
    const { kind, changes, mistake, proof } = event
    const placed = placedCells(changes)
    const moment: Moment = {
      text: changeText(changes),
      cell: changes[0]?.cell,
      ...(placed.length === 1 && { placed: placed[0]!.cell }),
      ...(mistake && { detail: t('replay.event.mistake') }),
    }
    switch (kind) {
      case 'autoNotes':
        return { text: t('replay.event.autoNotes', { count: changes.length }) }
      case 'sweep':
        return { text: t('replay.event.sweep', { count: changes.length }) }
      case 'restore':
        return { text: t('replay.event.restore') }
      case 'fix':
        return { ...moment, detail: t('replay.event.fix') }
      case 'hint':
        return proof
          ? { ...moment, ...proofText(proof) }
          : { ...moment, detail: t('replay.event.hintFilled') }
      default:
        return moment
    }
  }
  if (event.type === 'hint') {
    const technique = event.technique && techniqueOf(event.technique).name
    return {
      text: technique ? t('replay.event.hintOf', { technique }) : t('replay.event.hint'),
    }
  }
  if (event.type === 'explain') {
    const { cell, digit } = event
    return { text: t('replay.event.explain', { cell: cellName(cell), digit }), cell }
  }
  if (event.type === 'check') return { text: t('replay.event.check') }
  if (event.type === 'checkpoint') {
    return { text: t('replay.event.checkpoint', { name: event.name }) }
  }
  return { text: t('replay.event.complete') }
}

/** 메모가 없으면 소거해도 보드가 바뀌지 않으므로 무엇을 지웠는지 근거에서 적는다. */
function proofText({ technique, eliminations }: SolveStep): Pick<Moment, 'text' | 'detail'> {
  const cells = eliminations.map(({ cell }) => cell)
  const mask = eliminations.reduce((all, one) => all | one.mask, 0)
  const digits = digitsText(mask)
  return {
    text:
      cells.length === 1
        ? t('replay.event.hintStruck', { cell: cellName(cells[0]!), digits })
        : t('replay.event.hintStruckMany', { count: cells.length, digits }),
    detail: t('replay.event.hintStruckBy', { technique: techniqueOf(technique).name }),
  }
}

/** 근거 칸 모두에 그 숫자가 후보로 있을 때만 숫자를 따로 표시한다. */
export const sharedDigits = (
  cells: readonly number[],
  digits: number,
  cands: readonly number[],
): number => (cells.every(cell => (cands[cell]! & digits) === digits) ? digits : 0)
