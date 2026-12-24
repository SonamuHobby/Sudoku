import {
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { digitToBit } from '../../engine/bitmask.ts'
import { conflictCells, legalCandidates } from '../../engine/board.ts'
import { boxOf, colOf, rowOf } from '../../engine/topology.ts'
import { t } from '../../i18n/index.ts'
import type { GameState } from '../../state/gameTypes.ts'
import { useGameStore, useSettingsStore } from '../../state/stores.ts'
import { BoardMarks, type Marks } from '../board/BoardMarks.tsx'
import { CageLines, CageSums } from '../board/CageLines.tsx'
import { diagonalOf, ruleText } from '../board/cellRules.ts'
import { BoardEffects } from './BoardEffects.tsx'
import { type BoardGeometry, boardStyle, candidateAt, cellAt } from './boardGeometry.ts'
import { CellPad, type PadPlace } from './CellPad.tsx'
import {
  BLOCKED,
  CONFLICT,
  CURSOR,
  FAR,
  MID,
  MULTI,
  PEER,
  SAME,
  SudokuCell,
  WRONG,
} from './SudokuCell.tsx'

const NINE = [0, 1, 2, 3, 4, 5, 6, 7, 8]

/** 고른 칸이 있는 박스는 진하게, 행과 열은 멀어질수록 옅게 강조한다. */
function fadeOf(cursor: number, cell: number): number {
  if (boxOf(cursor) === boxOf(cell)) return 0
  const gap = Math.max(
    Math.abs(rowOf(cursor) - rowOf(cell)),
    Math.abs(colOf(cursor) - colOf(cell)),
  )
  return gap <= 3 ? MID : FAR
}

/** 지금 보여 줄 근거. 힌트, 마법봉, 이유 설명은 함께 열리지 않는다. */
function marksOf({ hint, explain, wand, eliminated }: GameState): Marks | null {
  if (wand?.found) {
    const { view, action } = wand.found
    const struck = action.kind === 'ELIMINATE_NOTES' ? action.targets : []
    const cells = view.focusCells.filter(cell => !('cell' in action) || cell !== action.cell)
    return { units: view.units, cells, digits: view.focusDigits, links: view.links, struck }
  }
  if (hint?.view) {
    const { units, focusCells, focusDigits, links } = hint.view
    return { units, cells: focusCells, digits: focusDigits, links, struck: hint.picks ?? [] }
  }
  if (explain?.reply) return { units: explain.reply.units, cells: explain.reply.focusCells }
  return eliminated.length ? { struck: eliminated } : null
}

interface Drag {
  start: number
  last: number
  moved: boolean
  wasCursor: boolean
  hadSelection: boolean
}

export function SudokuBoard({ geometry, scrolls }: { geometry: BoardGeometry; scrolls: boolean }) {
  const game = useGameStore()
  const { board, cursor, multi, shownDigit, pin, lastPlaced, hint, wand, explain, effect } = game
  const { givens, solution, rules, checked } = game.info!
  const settings = useSettingsStore(state => state.settings)
  const element = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  const anchor = useRef(cursor)
  const [pad, setPad] = useState<PadPlace | null>(null)

  // 배율이 정수가 아닐 때 보드가 물리 픽셀 경계에서 시작하도록 조금 민다.
  // transform으로 옮기면 선이 번지므로 배치 위치를 바꾼다.
  useLayoutEffect(() => {
    const node = element.current!
    node.style.left = node.style.top = '0px'
    const dpr = window.devicePixelRatio || 1
    const { left, top } = node.getBoundingClientRect()
    const shift = (at: number): string => `${(Math.round(at * dpr) - at * dpr) / dpr}px`
    node.style.left = shift(left)
    node.style.top = shift(top + window.scrollY)
  }, [geometry])

  // 보드에 포커스가 있거나 어디에도 없을 때만 선택한 칸으로 포커스를 옮긴다.
  useEffect(() => {
    const active = document.activeElement
    if (active === document.body || element.current!.contains(active)) {
      focusCell(element.current!, cursor)
    }
  }, [cursor])

  // 숫자를 놓았거나 다른 칸으로 옮겼으면 칸 옆의 숫자판은 할 일을 마쳤다.
  const padOpen = pad !== null && pad.cell === cursor && pad.value === board.values[cursor]
  if (pad && !padOpen) setPad(null)
  const closePad = useCallback((): void => setPad(null), [])
  // 숫자판이 포커스를 가진 채 사라졌으면 칸으로 돌려보낸다.
  useEffect(() => {
    if (!padOpen && document.activeElement === document.body) {
      focusCell(element.current!, useGameStore.getState().cursor)
    }
  }, [padOpen])
  const padAnchor = useCallback(
    () =>
      element.current!
        .querySelector(`[data-cell="${useGameStore.getState().cursor}"]`)!
        .getBoundingClientRect(),
    [],
  )
  /** 숫자를 넣을 수 있는 칸에서만 연다. 도전이나 질문에 답하는 중이면 칸만 고른다. */
  const openPad = (cell: number, focus: boolean): void => {
    const game = useGameStore.getState()
    game.setCursor(cell)
    if (givens[cell] || hint?.picks || explain) return
    setPad({ cell, value: board.values[cell]!, focus })
  }
  const onContextMenu = (event: MouseEvent): void => {
    event.preventDefault()
    drag.current = null
    const { left, top } = element.current!.getBoundingClientRect()
    openPad(cellAt(geometry, event.clientX - left, event.clientY - top), false)
  }
  const onKeyDown = (event: KeyboardEvent): void => {
    if (/^(Arrow|Key[WASD]$|Tab)/.test(event.code)) delete element.current!.dataset.pointer
    if (event.key !== 'ContextMenu' && !(event.key === 'F10' && event.shiftKey)) return
    event.preventDefault()
    openPad(cursor, true)
  }

  const conflicts = useMemo(() => conflictCells(board.values, rules), [board.values, rules])
  const legal = useMemo(() => legalCandidates(board.values, rules), [board.values, rules])
  // 직접 도전 중에는 내 메모 대신 지금 가능한 후보를 모두 보여 준다. 메모는 바뀌지 않는다.
  const notes = (hint?.picks && hint.view?.cands) || board.notes
  const marks = marksOf(game)
  const shown = pin || shownDigit || board.values[cursor]!

  const flagsOf = (cell: number): number => {
    const value = board.values[cell]!
    let flags = 0
    if (settings.highlightPeers && rules.sees(cursor, cell)) flags |= PEER | fadeOf(cursor, cell)
    if (settings.highlightSameDigit && value && value === shown) flags |= SAME
    // 여러 칸을 골랐을 때는 실제로 메모가 바뀔 칸만 선택된 것으로 표시한다.
    if (multi.includes(cell)) flags |= MULTI
    if (cell === cursor && (!multi.length || flags & MULTI)) flags |= CURSOR
    if (settings.showConflicts && conflicts.has(cell)) flags |= CONFLICT
    if (checked && value && value !== solution[cell]) flags |= WRONG
    if (settings.shadeBlocked && shown && !value && !(legal[cell]! & digitToBit(shown))) {
      flags |= BLOCKED
    }
    return flags
  }

  const point = (event: PointerEvent): [number, number] => {
    const { left, top } = element.current!.getBoundingClientRect()
    return [event.clientX - left, event.clientY - top]
  }

  const onPointerDown = (event: PointerEvent): void => {
    // 마우스로 고르는 동안에는 키보드용 포커스 테두리를 그리지 않는다.
    element.current!.dataset.pointer = ''
    if (event.button !== 0 || !event.isPrimary) return
    const game = useGameStore.getState()
    const cell = cellAt(geometry, ...point(event))
    drag.current = null
    if (event.ctrlKey || event.metaKey) {
      game.toggleSelected(cell)
      return
    }
    if (event.shiftKey) {
      if (!game.multi.length) anchor.current = game.cursor
      game.selectRange(anchor.current, cell)
      return
    }
    anchor.current = cell
    drag.current = {
      start: cell,
      last: cell,
      moved: false,
      wasCursor: game.cursor === cell,
      hadSelection: game.multi.length > 0,
    }
    game.setCursor(cell)
    if (!scrolls || event.pointerType === 'mouse') {
      element.current!.setPointerCapture(event.pointerId)
    }
  }

  const onPointerMove = (event: PointerEvent): void => {
    const current = drag.current
    if (!current || (scrolls && event.pointerType !== 'mouse')) return
    const cell = cellAt(geometry, ...point(event))
    if (cell === current.last) return
    current.last = cell
    current.moved = true
    useGameStore.getState().selectRange(current.start, cell)
  }

  const onPointerUp = (event: PointerEvent): void => {
    const current = drag.current
    drag.current = null
    // 끌어서 여러 칸을 고르거나 고른 칸을 풀 때는 숫자를 넣지 않는다.
    if (!current || current.moved || current.hadSelection) return
    const game = useGameStore.getState()
    if (game.hint?.picks) {
      game.togglePick(current.start, candidateAt(geometry, rules.kind, current.start, ...point(event)))
    } else if (game.memo && game.pin === null && current.wasCursor) {
      game.toggleCandidate(current.start, candidateAt(geometry, rules.kind, current.start, ...point(event)))
    } else {
      game.clickCell(current.start)
    }
  }

  const box = geometry.starts[2]! + geometry.cell - geometry.starts[0]!
  const preview = wand?.found?.action
  return (
    <>
      <div
        ref={element}
        className={`board ${rules.kind}${scrolls ? ' scrolls' : ''}${hint?.picks ? ' picking' : ''}${marks ? ' marked' : ''}`}
        role="grid"
        aria-label={t('board.label')}
        aria-multiselectable="true"
        aria-rowcount={9}
        aria-colcount={9}
        style={boardStyle(geometry, rules.kind)}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (drag.current = null)}
        onContextMenu={onContextMenu}
        onKeyDown={onKeyDown}
        onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) delete event.currentTarget.dataset.pointer
        }}
      >
        <BoxLines geometry={geometry} box={box} />
        {NINE.map(row => (
          <div role="row" key={row}>
            {NINE.map(col => {
              const cell = row * 9 + col
              const mask = notes[cell]!
              const lit = settings.highlightNotes && !hint?.picks && shown
              const hit = lit && mask & digitToBit(lit) ? lit : 0
              return (
                <SudokuCell
                  key={cell}
                  cell={cell}
                  value={board.values[cell]!}
                  notes={mask}
                  given={givens[cell] !== 0}
                  flags={flagsOf(cell)}
                  hit={hit}
                  tabbable={cell === cursor}
                  pop={lastPlaced?.cell === cell ? lastPlaced.revision : 0}
                  x={geometry.starts[col]!}
                  y={geometry.starts[row]!}
                  size={geometry.cell}
                  diagonal={diagonalOf(cell, rules)}
                  rule={ruleText(cell, rules)}
                  picked={
                    hint?.picks
                      ? (hint.picks.find(pick => pick.cell === cell)?.mask ?? 0)
                      : undefined
                  }
                />
              )
            })}
          </div>
        ))}
        {rules.kind === 'killer' && (
          <CageLines
            geometry={geometry}
            cages={rules.cages}
            active={(hint?.view ?? wand?.found?.view)?.cages.map(index => rules.cages[index]!.id)}
          />
        )}
        {marks && (
          <BoardMarks geometry={geometry} rules={rules} values={board.values} marks={marks} />
        )}
        {rules.kind === 'killer' && <CageSums geometry={geometry} cages={rules.cages} />}
        {preview && preview.kind !== 'ELIMINATE_NOTES' && (
          <span
            className={preview.kind === 'FIX_ERROR' ? 'wand-cell wrong' : 'wand-cell'}
            aria-hidden="true"
            style={{
              left: geometry.starts[colOf(preview.cell)],
              top: geometry.starts[rowOf(preview.cell)],
              width: geometry.cell,
              height: geometry.cell,
            }}
          >
            {preview.kind === 'PLACE_DIGIT' && preview.digit}
          </span>
        )}
        <BoardEffects effect={effect} board={board} rules={rules} geometry={geometry} />
      </div>
      {padOpen && <CellPad {...pad} anchor={padAnchor} onClose={closePad} />}
    </>
  )
}

const focusCell = (grid: HTMLElement, cell: number): void =>
  grid.querySelector<HTMLElement>(`[data-cell="${cell}"]`)?.focus({ preventScroll: true })

/** 박스 아홉 개의 바탕. 칸 사이로 보이는 이 바탕이 얇은 선이 되고, 보드 바탕이 굵은 선이 된다. */
export const BoxLines = ({ geometry, box }: { geometry: BoardGeometry; box: number }) =>
  NINE.map(i => (
    <div
      key={i}
      className="box-lines"
      aria-hidden="true"
      style={{
        left: geometry.starts[(i % 3) * 3],
        top: geometry.starts[Math.floor(i / 3) * 3],
        width: box,
        height: box,
      }}
    />
  ))
