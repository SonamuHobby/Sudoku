import { type ComponentProps, type KeyboardEvent, type Ref, useRef } from 'react'
import { t } from '../../i18n/index.ts'
import { StaticBoard } from '../board/StaticBoard.tsx'

const MOVES: Record<string, [number, number]> = {
  ArrowUp: [-1, 0],
  ArrowDown: [1, 0],
  ArrowLeft: [0, -1],
  ArrowRight: [0, 1],
}

interface Props extends Omit<ComponentProps<typeof StaticBoard>, 'onPick' | 'cursor'> {
  ref?: Ref<HTMLDivElement>
  cursor: number
  /** 커서가 있는 칸을 읽을 말 */
  describe(cell: number): string
  onCursor(cell: number): void
  onDigit(digit: number): void
  onErase(): void
  onEnter?(): void
  /** 마우스로 메모 자리를 눌렀다. 손가락으로는 메모 하나를 정확히 짚기 어려워 부르지 않는다 */
  onNote?(cell: number, digit: number): void
}

/** 방향키로 칸을 옮기고 숫자를 넣을 수 있는 보드. 게임 상태를 쓰지 않는 화면에서 쓴다. */
export function BoardField(props: Props) {
  const { ref, label, cursor, describe, onCursor, onDigit, onErase, onEnter, onNote, ...board } =
    props
  const field = useRef<HTMLDivElement>(null)

  const handle = ({ key, code, repeat }: KeyboardEvent): boolean => {
    const move = MOVES[key]
    // 한글 입력 상태에서는 key가 'Process'이므로 자판의 자리로 숫자를 읽는다.
    const digit = /^(?:[1-9]|Process)$/.test(key) && /^(?:Digit|Numpad)([1-9])$/.exec(code)?.[1]
    if (move) {
      const row = (Math.floor(cursor / 9) + move[0] + 9) % 9
      onCursor(row * 9 + ((cursor % 9) + move[1] + 9) % 9)
    } else if (digit) {
      if (!repeat) onDigit(Number(digit))
    } else if (key === 'Backspace' || key === 'Delete' || code === 'Digit0' || code === 'Numpad0') {
      onErase()
    } else if (key === 'Enter' && onEnter) {
      if (!repeat) onEnter()
    } else {
      return false
    }
    return true
  }

  return (
    <div
      ref={element => {
        field.current = element
        if (typeof ref === 'function') ref(element)
        else if (ref) ref.current = element
      }}
      className="board-field"
      role="application"
      aria-label={label}
      tabIndex={0}
      onKeyDown={event => {
        const { ctrlKey, metaKey, altKey } = event
        if (!ctrlKey && !metaKey && !altKey && handle(event)) event.preventDefault()
      }}
      // 칸이 아니라 보드 전체가 포커스를 받아야 방향키가 이어진다.
      onMouseDown={event => {
        event.preventDefault()
        field.current?.focus({ preventScroll: true })
      }}
    >
      <StaticBoard
        {...board}
        label={t('practice.board')}
        cursor={cursor}
        onPick={(cell, digit) => {
          onCursor(cell)
          if (!window.matchMedia('(pointer: coarse)').matches) onNote?.(cell, digit)
        }}
      />
      <p className="sr-only" aria-live="polite">
        {describe(cursor)}
      </p>
    </div>
  )
}
