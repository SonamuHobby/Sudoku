import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { CLASSIC, type Rules } from '../../engine/topology.ts'
import type { Values } from '../../engine/types.ts'
import {
  type BoardGeometry,
  boardGeometry,
  boardStyle,
  candidateAt,
  cellAt,
} from '../play/boardGeometry.ts'
import { BoxLines } from '../play/SudokuBoard.tsx'
import { t } from '../../i18n/index.ts'
import { cellLabel, CURSOR, SudokuCell } from '../play/SudokuCell.tsx'
import { BoardMarks, type Marks } from './BoardMarks.tsx'
import { CageLines, CageSums } from './CageLines.tsx'
import { diagonalOf, ruleText } from './cellRules.ts'

interface Props {
  label: string
  values: Values
  /** 굵게 그릴 초기 숫자. 없으면 모두 초기 숫자로 본다 */
  givens?: Values
  /** 칸마다 9비트 메모 */
  notes?: readonly number[]
  rules?: Rules
  marks?: Marks
  /** 선택 테두리를 그릴 칸 */
  cursor?: number
  /** 방금 놓은 칸 */
  placed?: number
  /** 칸이나 메모를 누를 수 있게 한다. 숫자는 누른 자리의 메모 */
  onPick?(cell: number, digit: number): void
  children?: (geometry: BoardGeometry) => ReactNode
}

/** 도감, 연습, 복기에 쓰는 보드. 게임 상태를 쓰지 않으며 너비에 맞춰 커진다. */
export function StaticBoard(props: Props) {
  const { label, values, givens = values, notes, rules = CLASSIC, marks, cursor, placed } = props
  const { onPick, children } = props
  const slot = useRef<HTMLDivElement>(null)
  const [geometry, setGeometry] = useState<BoardGeometry | null>(null)

  useLayoutEffect(() => {
    const element = slot.current!
    const measure = (): void =>
      setGeometry(boardGeometry(element.clientWidth, 22, window.devicePixelRatio || 1))
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const names = ['board', 'static', rules.kind].join(' ')
  return (
    <div className="static-slot" ref={slot}>
      {geometry && (
        <div
          className={names}
          role="group"
          aria-label={label}
          style={boardStyle(geometry, rules.kind)}
          onClick={
            onPick &&
            (event => {
              const { left, top } = event.currentTarget.getBoundingClientRect()
              const [x, y] = [event.clientX - left, event.clientY - top]
              const cell = cellAt(geometry, x, y)
              onPick(cell, candidateAt(geometry, rules.kind, cell, x, y))
            })
          }
        >
          <BoxLines
            geometry={geometry}
            box={geometry.starts[2]! + geometry.cell - geometry.starts[0]!}
          />
          <p className="sr-only">
            {values
              .map((value, cell) => {
                const mask = notes?.[cell] ?? 0
                return cellLabel(cell, value, mask, !!givens[cell], 0, undefined, ruleText(cell, rules))
              })
              .join(t('list.stop'))}
          </p>
          <div aria-hidden="true">
            {values.map((value, cell) => (
              <SudokuCell
                key={cell}
                cell={cell}
                value={value}
                notes={notes?.[cell] ?? 0}
                given={givens[cell] !== 0}
                flags={cell === cursor ? CURSOR : 0}
                hit={0}
                tabbable={false}
                pop={cell === placed ? 1 : 0}
                x={geometry.starts[cell % 9]!}
                y={geometry.starts[Math.floor(cell / 9)]!}
                size={geometry.cell}
                diagonal={diagonalOf(cell, rules)}
              />
            ))}
          </div>
          {rules.kind === 'killer' && <CageLines geometry={geometry} cages={rules.cages} />}
          {marks && <BoardMarks geometry={geometry} rules={rules} values={values} marks={marks} />}
          {children?.(geometry)}
          {rules.kind === 'killer' && <CageSums geometry={geometry} cages={rules.cages} />}
        </div>
      )}
    </div>
  )
}
