import type { MouseEvent } from 'react'
import { conflictCells } from '../../engine/board.ts'
import { useGameStore } from '../../state/stores.ts'
import { Icon } from '../common/Icon.tsx'

interface ToolsProps {
  onFillNotes(): void
  keeping: boolean
  onKeep(): void
}

/** 윗줄은 입력, 아랫줄은 도움 */
export function Tools({ onFillNotes, keeping, onKeep }: ToolsProps) {
  const game = useGameStore()
  const idle = game.phase !== 'playing'
  const { board, memo, pin, hint, wand, explain } = game
  return (
    <div className="tools" role="group" aria-label="도구">
      <button onClick={game.undo} disabled={idle || !board.undo.length}>
        <Icon name="undo" />
        되돌리기
      </button>
      <button onClick={game.redo} disabled={idle || !board.redo.length} aria-label="다시 실행">
        <Icon name="redo" />
        다시
      </button>
      <button onClick={game.erase} disabled={idle}>
        <Icon name="erase" />
        지우기
      </button>
      <button onClick={game.toggleMemo} disabled={idle} aria-pressed={memo}>
        <Icon name="pen" />
        메모
      </button>
      <button onClick={game.togglePin} disabled={idle} aria-pressed={pin !== null}>
        <Icon name="pin" />
        숫자 고정
      </button>
      <button
        onClick={() => void game.useWand()}
        disabled={idle}
        aria-expanded={wand !== null}
        title="다음 한 수를 찾아 바로 놓습니다 (F)"
      >
        <Icon name="wand" />
        마법봉
      </button>
      <button
        onClick={() => void game.requestHint()}
        disabled={idle}
        aria-expanded={hint !== null}
        title="근거부터 한 단계씩 알려 줍니다 (H)"
      >
        <Icon name="hint" />
        힌트
      </button>
      <button onClick={game.toggleExplain} disabled={idle} aria-pressed={explain !== null}>
        <Icon name="ask" />
        이유 묻기
      </button>
      <button onClick={onFillNotes} disabled={idle}>
        <Icon name="fill" />
        메모 채우기
      </button>
      <button onClick={onKeep} disabled={idle} aria-pressed={keeping}>
        <Icon name="keep" />
        보드 보관
      </button>
    </div>
  )
}

export function NumberPad() {
  const { board, cursor, pin, phase, info, multi, inputDigit, toggleCandidate } = useGameStore()
  const idle = phase !== 'playing'
  const conflicts = conflictCells(board.values, info!.rules)
  /** 모드와 관계없이 메모로 적는다. */
  const note = (event: MouseEvent, digit: number): void => {
    event.preventDefault()
    if (idle) return
    if (multi.length) inputDigit(digit, true)
    else toggleCandidate(cursor, digit)
  }
  return (
    <div className="pad-area">
      <div className="pad" role="group" aria-label="숫자 입력">
        {[1, 2, 3, 4, 5, 6, 7, 8, 9].map(digit => {
          const cells = board.values.flatMap((value, cell) => (value === digit ? [cell] : []))
          const left = Math.max(0, 9 - cells.length)
          // 중복이 있으면 9개를 놓았어도 끝난 것으로 표시하지 않는다.
          const done = cells.length === 9 && !cells.some(cell => conflicts.has(cell))
          return (
            <button
              key={digit}
              className={done ? 'done' : undefined}
              disabled={idle}
              onClick={() => inputDigit(digit)}
              onContextMenu={event => note(event, digit)}
              aria-label={`숫자 ${digit}, ${done ? '모두 놓음' : `${left}개 남음`}`}
              aria-pressed={pin === null ? undefined : pin === digit}
            >
              {digit}
              {/* 개수는 이름에 들어 있으므로 글자가 아니라 CSS로 그린다. */}
              <small data-left={done ? undefined : left}>{done && <Icon name="check" />}</small>
            </button>
          )
        })}
      </div>
    </div>
  )
}
