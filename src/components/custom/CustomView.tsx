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
import { startCustom } from '../../state/startGame.ts'
import { repository, useGameStore } from '../../state/stores.ts'
import { supply } from '../../state/supply.ts'
import { CancelledError } from '../../state/workerClient.ts'
import type { SessionSummary } from '../../storage/types.ts'
import { StaticBoard } from '../board/StaticBoard.tsx'
import { cellName, gameTitle, GRADE } from '../common/text.ts'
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
      return '문제를 붙여넣거나 보드에 숫자를 넣어 주세요.'
    case 'character': {
      const { character, line, column } = outcome
      return `${line ? `${line}번째 줄 ` : ''}${column}번째 글자(${character})를 읽을 수 없습니다. 숫자와 점, 공백만 쓸 수 있습니다.`
    }
    case 'length':
      return `81칸이 필요한데 ${outcome.count}칸을 읽었습니다. ${outcome.count < 81 ? '빠진' : '더 들어간'} 칸이 없는지 확인해 주세요.`
    case 'conflict': {
      const names = outcome.cells.slice(0, 4).map(cellName).join(', ')
      const more = outcome.cells.length > 4 ? ` 등 ${outcome.cells.length}칸` : ''
      return `같은 행이나 열, 박스에 같은 숫자가 있습니다. ${names}${more}을 확인해 주세요.`
    }
    case 'none':
      return '답이 없는 문제입니다. 옮겨 적으면서 바뀐 숫자가 없는지 확인해 주세요.'
    case 'multiple':
      return '답이 여러 개인 문제입니다. 빠진 숫자가 없는지 확인해 주세요.'
    case 'ungraded':
      return '답은 하나로 정해집니다. 다만 이 앱이 아는 기법만으로는 끝까지 풀리지 않아 등급과 힌트를 드릴 수 없고, 그래서 시작할 수 없습니다.'
    case 'complete':
      return '빈칸이 없는 보드입니다. 풀 칸이 있는 문제를 넣어 주세요.'
    case 'undecided':
      return '답이 하나인지 끝까지 확인하지 못했습니다. 답이 없다는 뜻은 아닙니다. 빠진 숫자가 있으면 채운 뒤 다시 확인해 주세요.'
    case 'making':
      return '공유 코드로 문제를 만들고 있습니다.'
    case 'failed':
      return '문제를 만들지 못했습니다. 다시 확인해 주세요.'
    case 'damaged-code':
      return '공유 코드를 읽을 수 없습니다. 빠지거나 바뀐 글자가 없는지 확인해 주세요.'
    case 'unsupported-code':
      return `코드는 온전하지만 이 앱이 지원하지 않는 버전(${outcome.version})입니다. 앱을 업데이트한 뒤 다시 시도해 주세요.`
    case 'playable': {
      const { difficulty, knots, variant } = outcome.puzzle
      const kind = variant ? (variant.kind === 'killer' ? '킬러 ' : '대각선 ') : ''
      return `풀 수 있는 문제입니다. ${kind}${GRADE[difficulty].name}, ${knots ? `옹이 ${knots}개` : '옹이 없음'}.`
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
      <PageTop title="문제 가져오기" />
      <div className="bench">
        <div className="bench-text">
          <label htmlFor="custom-text">문제나 공유 코드 붙여넣기</label>
          <textarea
            id="custom-text"
            rows={9}
            spellCheck={false}
            autoCapitalize="off"
            aria-describedby="custom-help"
            value={text}
            onChange={event => edit(event.target.value)}
          />
          <p id="custom-help">
            81칸을 차례로 적습니다. 빈칸은 0, 점, 공백 중 편한 것으로 적어 주세요. 보드에 바로 넣어도
            됩니다.
          </p>
        </div>

        <div className="bench-board">
          {puzzle?.variant ? (
            <StaticBoard label="가져온 문제" values={values} rules={rulesFor(puzzle.variant)} />
          ) : (
            <BoardField
              label="문제 보드. 방향키로 칸을 옮기고 숫자 키로 숫자를 넣습니다."
              values={values}
              cursor={cursor}
              marks={outcome?.status === 'conflict' ? { cells: outcome.cells } : undefined}
              describe={cell => `${cellName(cell)}, ${values[cell] || '빈칸'}`}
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
            {startFailed && <p>문제를 시작하지 못했습니다. 다시 눌러 주세요.</p>}
          </div>
          {playing && puzzle ? (
            <Ask
              text={`풀던 ${gameTitle(playing)} 판을 그만두고 이 문제를 새로 시작할까요? 새 판에 첫 숫자를 넣기 전까지는 풀던 판이 그대로 남아 있습니다.`}
              onStart={() => startCustom(puzzle, playing.id)}
              onCancel={() => setPlaying(null)}
            />
          ) : (
            <div className="bench-actions">
              {puzzle ? (
                <button ref={start} className="button main" onClick={() => void play(puzzle)}>
                  이 문제 풀기
                </button>
              ) : outcome?.status === 'making' ? (
                <button className="button sub" onClick={() => edit(text)}>
                  그만두기
                </button>
              ) : (
                <button className="button main" onClick={check}>
                  문제 확인
                </button>
              )}
              {text && (
                <button className="button sub" onClick={() => edit('')}>
                  모두 지우기
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </main>
  )
}
