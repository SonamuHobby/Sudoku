import '../../styles/guide.css'
import '../../styles/practice.css'
import '../../styles/custom.css'
import { useEffect, useRef, useState } from 'react'
import { parseGrid } from '../../engine/board.ts'
import {
  checkCustom,
  type CustomCheck,
  type GridText,
  readGrid,
} from '../../engine/customPuzzle.ts'
import { rulesFor } from '../../engine/topology.ts'
import type { Puzzle } from '../../engine/types.ts'
import { t } from '../../i18n/index.ts'
import { startCustom } from '../../state/startGame.ts'
import { repository, useGameStore } from '../../state/stores.ts'
import { supply } from '../../state/supply.ts'
import { CancelledError } from '../../state/workerClient.ts'
import type { SessionSummary } from '../../storage/types.ts'
import { StaticBoard } from '../board/StaticBoard.tsx'
import { cellName, gameTitle } from '../common/text.ts'
import { PageTop } from '../common/PageTop.tsx'
import { BoardField } from '../practice/BoardField.tsx'
import { DigitPad } from '../practice/DigitPad.tsx'
import { Ask } from '../trail/Ask.tsx'

type Outcome =
  | CustomCheck
  | Exclude<GridText, { status: 'ok' }>
  | { status: 'empty' }
  | { status: 'making' }
  | { status: 'failed' }
  | { status: 'damaged-code' }
  | { status: 'unsupported-code'; version: string }

const EMPTY = '0'.repeat(81)
/** 공유 코드에는 언제나 쌍점이 있고 81칸 문제에는 없다 */
const isCode = (text: string): boolean => text.includes(':')
const asRows = (givens: string): string =>
  givens.replace(/0/g, '.').replace(/.{9}(?=.)/g, '$&\n')

function messageOf(outcome: Outcome): string {
  switch (outcome.status) {
    case 'empty':
      return t('customView.outcome.empty')
    case 'character': {
      const { character, line, column } = outcome
      return line
        ? t('customView.outcome.characterInLine', { line, column, character })
        : t('customView.outcome.character', { column, character })
    }
    case 'length':
      return t(
        outcome.count < 81 ? 'customView.outcome.tooShort' : 'customView.outcome.tooLong',
        { count: outcome.count },
      )
    case 'conflict': {
      const cells = outcome.cells.slice(0, 4).map(cellName).join(t('list.separator'))
      const count = outcome.cells.length
      return count > 4
        ? t('customView.outcome.conflictMore', { cells, count })
        : t('customView.outcome.conflict', { cells })
    }
    case 'none':
      return t('customView.outcome.none')
    case 'multiple':
      return t('customView.outcome.multiple')
    case 'ungraded':
      return t('customView.outcome.ungraded')
    case 'complete':
      return t('customView.outcome.complete')
    case 'undecided':
      return t('customView.outcome.undecided')
    case 'making':
      return t('customView.outcome.making')
    case 'failed':
      return t('customView.outcome.failed')
    case 'damaged-code':
      return t('customView.outcome.damagedCode')
    case 'unsupported-code':
      return t('customView.outcome.unsupportedCode', { version: outcome.version })
    case 'playable': {
      const { difficulty, knots, variant } = outcome.puzzle
      const game = gameTitle({ mode: variant?.kind ?? 'classic', difficulty })
      return knots
        ? t('customView.outcome.playable', { game, count: knots })
        : t('customView.outcome.playableNoKnots', { game })
    }
  }
}

export function CustomView() {
  const [text, setText] = useState('')
  const [cursor, setCursor] = useState(0)
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [playing, setPlaying] = useState<SessionSummary | null>(null)
  const [startFailed, setStartFailed] = useState(false)
  const start = useRef<HTMLButtonElement>(null)
  const turn = useRef(0)

  // 화면을 떠난 뒤에는 만들던 문제가 필요 없다.
  useEffect(() => () => supply.cancel(), [])
  const puzzle = outcome?.status === 'playable' ? outcome.puzzle : null
  useEffect(() => {
    if (puzzle) start.current?.focus()
  }, [puzzle])

  const read = isCode(text) ? null : readGrid(text)
  const givens = puzzle?.givens ?? (read?.status === 'ok' ? read.givens : EMPTY)
  const values = parseGrid(givens)!

  const edit = (next: string): void => {
    if (outcome?.status === 'making') supply.cancel()
    turn.current++
    setText(next)
    setOutcome(null)
    setPlaying(null)
    setStartFailed(false)
  }
  const place = (digit: number): void => {
    const next = values.with(cursor, values[cursor] === digit ? 0 : digit).join('')
    edit(next === EMPTY ? '' : asRows(next))
  }

  const openCode = async (code: string): Promise<void> => {
    const mine = ++turn.current
    setOutcome({ status: 'making' })
    let result: Outcome
    try {
      const shared = await supply.fromSeed(code)
      if (shared.status === 'ok') result = { status: 'playable', puzzle: shared.puzzle }
      else if (shared.status === 'invalid') result = { status: 'damaged-code' }
      else result = { status: 'unsupported-code', version: shared.version }
    } catch (error) {
      if (error instanceof CancelledError) return
      result = { status: 'failed' }
    }
    if (turn.current === mine) setOutcome(result)
  }
  const check = (): void => {
    if (!read) void openCode(text)
    else if (givens === EMPTY && (read.status === 'ok' || !text.trim())) {
      setOutcome({ status: 'empty' })
    } else setOutcome(read.status === 'ok' ? checkCustom(givens) : read)
  }

  const play = async (chosen: Puzzle): Promise<void> => {
    setStartFailed(false)
    try {
      await useGameStore.getState().settle()
      const sessions = await repository.listActiveSessions()
      const active = sessions.find(({ mode }) => mode === 'custom')
      if (active) setPlaying(active)
      else startCustom(chosen)
    } catch {
      setStartFailed(true)
    }
  }

  return (
    <main className="forest sheet practice custom">
      <PageTop title={t('customView.title')} />
      <div className="bench">
        <div className="bench-text">
          <label htmlFor="custom-text">{t('customView.input')}</label>
          <textarea
            id="custom-text"
            rows={9}
            spellCheck={false}
            autoCapitalize="off"
            aria-describedby="custom-help"
            value={text}
            onChange={event => edit(event.target.value)}
          />
          <p id="custom-help">{t('customView.inputHelp')}</p>
        </div>

        <div className="bench-board">
          {puzzle?.variant ? (
            <StaticBoard
              label={t('customView.imported')}
              values={values}
              rules={rulesFor(puzzle.variant)}
            />
          ) : (
            <BoardField
              label={t('customView.board')}
              values={values}
              cursor={cursor}
              marks={outcome?.status === 'conflict' ? { cells: outcome.cells } : undefined}
              describe={cell =>
                values[cell]
                  ? t('customView.cell', { cell: cellName(cell), digit: values[cell] })
                  : t('customView.cellEmpty', { cell: cellName(cell) })
              }
              onCursor={setCursor}
              onDigit={place}
              onErase={() => values[cursor] && place(values[cursor])}
              onEnter={check}
            />
          )}
        </div>

        <div className="bench-side">
          {!puzzle?.variant && (
            <DigitPad picked={digit => values[cursor] === digit} onDigit={place} />
          )}
          <div className="bench-result" role="status">
            {outcome && <p>{messageOf(outcome)}</p>}
            {startFailed && <p>{t('customView.startFailed')}</p>}
          </div>
          {playing && puzzle ? (
            <Ask
              text={t('customView.replace', { game: gameTitle(playing) })}
              onStart={() => startCustom(puzzle, playing.id)}
              onCancel={() => setPlaying(null)}
            />
          ) : (
            <div className="bench-actions">
              {puzzle ? (
                <button ref={start} className="button main" onClick={() => void play(puzzle)}>
                  {t('customView.play')}
                </button>
              ) : outcome?.status === 'making' ? (
                <button className="button sub" onClick={() => edit(text)}>
                  {t('customView.cancel')}
                </button>
              ) : (
                <button className="button main" onClick={check}>
                  {t('customView.check')}
                </button>
              )}
              {text && (
                <button className="button sub" onClick={() => edit('')}>
                  {t('customView.clear')}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </main>
  )
}
