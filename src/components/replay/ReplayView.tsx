import { type ReactNode, useCallback, useMemo, useState } from 'react'
import { parseGrid } from '../../engine/board.ts'
import { explainStep, hintParts } from '../../engine/explain.ts'
import { applyStep, createState } from '../../engine/logicalSolver.ts'
import { type LogicState, techniqueOf } from '../../engine/techniques/index.ts'
import { type Rules, rulesFor } from '../../engine/topology.ts'
import type { SolveStep } from '../../engine/types.ts'
import { t } from '../../i18n/index.ts'
import { applyEvent, type Board, createBoard, type GameEvent } from '../../state/gameModel.ts'
import { useNav } from '../../state/nav.ts'
import { repository } from '../../state/stores.ts'
import { localDateOf } from '../../storage/stats.ts'
import type { Session } from '../../storage/types.ts'
import type { Marks } from '../board/BoardMarks.tsx'
import { StaticBoard } from '../board/StaticBoard.tsx'
import { clockText, dayText, durationText, gameTitle } from '../common/text.ts'
import { Page, Tabs } from '../records/Page.tsx'
import { Unread } from '../records/Unread.tsx'
import { useRecord } from '../records/useRecord.ts'
import { describeEvent, sharedDigits } from './describe.ts'
import '../../styles/replay.css'

type Tab = 'mine' | 'guide'
const TABS: readonly { id: Tab; name: string }[] = [
  { id: 'mine', name: t('replay.mine') },
  { id: 'guide', name: t('replay.guide') },
]

/** 한 장면. 보드와 옆에 적을 글 */
interface Frame {
  values: readonly number[]
  notes?: readonly number[]
  marks?: Marks
  cursor?: number
  placed?: number
  /** 글 위에 작게 적는 시각이나 기법 이름 */
  tag?: string
  text: string
  detail?: string
}

/** 저장된 기록을 처음부터 순서대로 재생한다. 저장소에는 쓰지 않는다. */
function myFrames(givens: readonly number[], events: readonly GameEvent[]): Frame[] {
  let board: Board = createBoard(givens)
  const frames: Frame[] = [
    { values: board.values, notes: board.notes, text: t('replay.first') },
  ]
  for (const event of events) {
    const { text, detail, cell, placed } = describeEvent(event, board)
    board = applyEvent(board, event)
    frames.push({
      values: board.values,
      notes: board.notes,
      cursor: cell,
      placed,
      tag: clockText(event.at),
      text,
      detail,
    })
  }
  return frames
}

/** 추천 풀이의 한 단계. 놓는 단계는 놓은 뒤를, 지우는 단계는 후보와 함께 지울 것을 보여 준다. */
function guideFrame(step: SolveStep, before: LogicState, after: LogicState): Frame {
  const { units, focusCells, links } = hintParts(step, before)[2]
  const frame = { tag: techniqueOf(step.technique).name, text: explainStep(step, before) }
  if (step.place) {
    const { cell } = step.place
    return {
      ...frame,
      values: after.values,
      marks: { units, cells: focusCells, links },
      cursor: cell,
      placed: cell,
    }
  }
  return {
    ...frame,
    values: before.values,
    notes: before.cands,
    marks: {
      units,
      cells: step.cells,
      // 케이지 합은 남는 숫자가 많아 모두 적으면 칸이 가려진다.
      digits:
        step.technique === 'CAGE_SUM' ? 0 : sharedDigits(step.cells, step.digits, before.cands),
      links,
      struck: step.eliminations,
    },
  }
}

function guideFrames(
  givens: readonly number[],
  path: readonly SolveStep[],
  rules: Rules,
): Frame[] {
  const state = createState(givens, rules)
  const copy = (): LogicState => ({ ...state, values: [...state.values], cands: [...state.cands] })
  const frames: Frame[] = [{ values: [...givens], text: t('replay.first') }]
  for (const step of path) {
    const before = copy()
    applyStep(state, step)
    frames.push(guideFrame(step, before, copy()))
  }
  return frames
}

export function ReplayView() {
  const gameId = useNav(({ screen }) => (screen.name === 'replay' ? screen.gameId : ''))
  const { data, failed, retry } = useRecord(
    useCallback(async () => ({ session: await repository.loadSession(gameId) }), [gameId]),
  )
  const session = data?.session
  return (
    <Page title={t('replay.title')} note={session ? noteText(session) : undefined}>
      {failed && <Unread onRetry={retry} />}
      {data && !session && <p className="empty">{t('replay.missing')}</p>}
      {session && <Replay session={session} />}
    </Page>
  )
}

function noteText({ game }: Session): string {
  const date = localDateOf(game.endedAt!)
  // 그 기간 안에 푼 도전이면 날짜를 두 번 적지 않는다.
  const title = gameTitle(game, date)
  return t('replay.note', { date: dayText(date), title, time: durationText(game.elapsedMs) })
}

function Replay({ session: { game, events } }: { session: Session }) {
  const [tab, setTab] = useState<Tab>('mine')
  const [at, setAt] = useState<Record<Tab, number>>({ mine: 0, guide: 0 })
  const { givens, rules, mine, guide } = useMemo(() => {
    const givens = parseGrid(game.givens)!
    const rules = rulesFor(game.variant)
    const build = (make: () => Frame[]): Frame[] | null => {
      try {
        return make()
      } catch {
        return null
      }
    }
    return {
      givens,
      rules,
      mine: build(() => myFrames(givens, events)),
      guide: build(() => guideFrames(givens, game.rating.path, rules)),
    }
  }, [game, events])
  const frames = tab === 'mine' ? mine : guide

  return (
    <Tabs<Tab> label={t('replay.tabs')} tabs={TABS} current={tab} onChange={setTab}>
      {frames ? (
        <Player
          frames={frames}
          givens={givens}
          rules={rules}
          at={at[tab]}
          onMove={next => setAt({ ...at, [tab]: next })}
        />
      ) : (
        <p className="empty">{t('replay.broken')}</p>
      )}
    </Tabs>
  )
}

interface PlayerProps {
  frames: readonly Frame[]
  givens: readonly number[]
  rules: Rules
  at: number
  onMove(at: number): void
}

function Player({ frames, givens, rules, at, onMove }: PlayerProps): ReactNode {
  const last = frames.length - 1
  const { values, notes, marks, cursor, placed, tag, text, detail } = frames[at]!
  const step = (by: number): void => onMove(Math.min(last, Math.max(0, at + by)))
  return (
    <div className="player">
      <StaticBoard
        label={t('replay.board', { n: at })}
        values={values}
        givens={givens}
        notes={notes}
        rules={rules}
        marks={marks}
        cursor={cursor}
        placed={placed}
      />
      <div className="player-side">
        <div className="player-keys">
          {/* 끝에 닿았을 때 포커스를 잃지 않도록 disabled를 쓰지 않는다. */}
          <button className="button sub" aria-disabled={at === 0} onClick={() => step(-1)}>
            {t('replay.previous')}
          </button>
          <p className="tnum">
            <strong>{at}</strong> / {last}
          </p>
          <button className="button sub" aria-disabled={at === last} onClick={() => step(1)}>
            {t('replay.next')}
          </button>
        </div>
        <input
          type="range"
          min={0}
          max={last}
          value={at}
          aria-label={t('replay.order')}
          aria-valuetext={t('replay.position', { total: last, n: at })}
          onChange={event => onMove(Number(event.target.value))}
        />
        <div className="player-text" aria-live="polite">
          {tag && <p className="player-tag tnum">{tag}</p>}
          <p>{text}</p>
          {detail && <p className="player-detail">{detail}</p>}
        </div>
      </div>
    </div>
  )
}
