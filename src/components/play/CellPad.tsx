import { type KeyboardEvent, useEffect, useLayoutEffect, useRef } from 'react'
import { digitToBit } from '../../engine/bitmask.ts'
import { t } from '../../i18n/index.ts'
import { useGameStore } from '../../state/stores.ts'
import { Icon } from '../common/Icon.tsx'
import { cellName } from '../common/text.ts'

const GAP = 8
const STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 }

export interface PadPlace {
  cell: number
  /** 열 때 칸에 있던 숫자. 숫자가 바뀌면 할 일을 마친 것이므로 닫는다 */
  value: number
  /** 키보드로 열었으면 숫자판으로 포커스를 옮긴다 */
  focus: boolean
}

interface Props extends PadPlace {
  /** 화면에서 이 칸이 있는 자리 */
  anchor(): DOMRect
  onClose(): void
}

/** 칸 옆에 뜨는 숫자판. 왼쪽 단추는 지금 모드대로, 오른쪽 단추는 언제나 메모로 적는다. */
export function CellPad({ cell, focus, anchor, onClose }: Props) {
  const { board, memo, info, putDigit, toggleCandidate, erase, toggleMemo } = useGameStore()
  const element = useRef<HTMLDivElement>(null)
  const notes = board.notes[cell]!

  // 칸을 가리지 않도록 옆에 놓는다. 오른쪽이 모자라면 왼쪽, 위아래는 화면 안으로 민다.
  useLayoutEffect(() => {
    const node = element.current!
    const at = anchor()
    const { offsetWidth: width, offsetHeight: height } = node
    const inside = (value: number, limit: number): number =>
      Math.max(GAP, Math.min(value, limit - GAP))
    const right = at.right + GAP
    const left = right + width + GAP <= window.innerWidth ? right : at.left - GAP - width
    node.style.left = `${inside(left, window.innerWidth - width)}px`
    node.style.top = `${inside(at.top + (at.height - height) / 2, window.innerHeight - height)}px`
    if (focus) node.querySelector('button')!.focus()
  }, [anchor, focus])

  useEffect(() => {
    const node = element.current!
    const onPointerDown = (event: Event): void => {
      if (!node.contains(event.target as Node)) onClose()
    }
    // 보드에 포커스가 있어도 Escape가 일시정지보다 먼저 이 판을 닫게 한다.
    const onKeyDown = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('scroll', onClose, true)
    window.addEventListener('resize', onClose)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('scroll', onClose, true)
      window.removeEventListener('resize', onClose)
    }
  }, [onClose])

  const onKeyDown = (event: KeyboardEvent): void => {
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(event.code)?.[1]
    const step = STEPS[event.key]
    if (digit) {
      putDigit(cell, Number(digit))
    } else if (step) {
      const buttons = [...element.current!.querySelectorAll('button')]
      const next = buttons.indexOf(document.activeElement as HTMLButtonElement) + step
      buttons[Math.min(buttons.length - 1, Math.max(0, next))]!.focus()
    } else {
      return
    }
    event.preventDefault()
    event.stopPropagation()
  }

  return (
    <div
      ref={element}
      className="cell-pad"
      role="dialog"
      aria-label={t(memo ? 'play.cellPad.memoLabel' : 'play.cellPad.placeLabel', {
        cell: cellName(cell),
      })}
      onMouseDown={event => event.preventDefault()}
      onContextMenu={event => event.preventDefault()}
      onKeyDown={onKeyDown}
    >
      {[1, 2, 3, 4, 5, 6, 7, 8, 9].map(digit => (
        <button
          key={digit}
          className={memo ? 'digit-key as-note' : 'digit-key'}
          aria-label={t(memo ? 'play.cellPad.note' : 'play.cellPad.digit', { digit })}
          aria-pressed={
            memo ? (notes & digitToBit(digit)) !== 0 : board.values[cell] === digit
          }
          onClick={() => putDigit(cell, digit)}
          onContextMenu={() => toggleCandidate(cell, digit)}
        >
          {digit}
        </button>
      ))}
      <button className="pad-mode" aria-pressed={memo} onClick={toggleMemo}>
        <Icon name="pen" />
        {t('play.tools.memo')}
      </button>
      <button
        className="pad-erase"
        disabled={!info || (!board.values[cell] && !notes)}
        onClick={erase}
      >
        <Icon name="erase" />
        {t('play.tools.erase')}
      </button>
    </div>
  )
}
