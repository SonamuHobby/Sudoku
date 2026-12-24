import type { MouseEvent } from 'react'
import { conflictCells } from '../../engine/board.ts'
import { t } from '../../i18n/index.ts'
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
    <div className="tools" role="group" aria-label={t('play.tools.label')}>
      <button onClick={game.undo} disabled={idle || !board.undo.length}>
        <Icon name="undo" />
        {t('play.tools.undo')}
      </button>
      <button
        onClick={game.redo}
        disabled={idle || !board.redo.length}
        aria-label={t('play.tools.redoLabel')}
      >
        <Icon name="redo" />
        {t('play.tools.redo')}
      </button>
      <button onClick={game.erase} disabled={idle}>
        <Icon name="erase" />
        {t('play.tools.erase')}
      </button>
      <button onClick={game.toggleMemo} disabled={idle} aria-pressed={memo}>
        <Icon name="pen" />
        {t('play.tools.memo')}
      </button>
      <button onClick={game.togglePin} disabled={idle} aria-pressed={pin !== null}>
        <Icon name="pin" />
        {t('play.tools.pin')}
      </button>
      <button
        onClick={() => void game.useWand()}
        disabled={idle}
        aria-expanded={wand !== null}
        title={t('play.tools.wandTip')}
      >
        <Icon name="wand" />
        {t('play.tools.wand')}
      </button>
      <button
        onClick={() => void game.requestHint()}
        disabled={idle}
        aria-expanded={hint !== null}
        title={t('play.tools.hintTip')}
      >
        <Icon name="hint" />
        {t('play.tools.hint')}
      </button>
      <button onClick={game.toggleExplain} disabled={idle} aria-pressed={explain !== null}>
        <Icon name="ask" />
        {t('play.tools.explain')}
      </button>
      <button onClick={onFillNotes} disabled={idle}>
        <Icon name="fill" />
        {t('play.tools.fillNotes')}
      </button>
      <button onClick={onKeep} disabled={idle} aria-pressed={keeping}>
        <Icon name="keep" />
        {t('play.tools.keep')}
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
      <div className="pad" role="group" aria-label={t('play.pad.label')}>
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
              aria-label={
                done
                  ? t('play.pad.digitDone', { digit })
                  : t('play.pad.digitLeft', { digit, count: left })
              }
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
