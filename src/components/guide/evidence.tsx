import { hintParts } from '../../engine/explain.ts'
import type { LogicState } from '../../engine/techniques/index.ts'
import type { Elimination, SolveStep } from '../../engine/types.ts'
import { BoardMarks, type Marks } from '../board/BoardMarks.tsx'
import { StaticBoard } from '../board/StaticBoard.tsx'
import type { BoardGeometry } from '../play/boardGeometry.ts'

export type Evidence = Omit<Marks, 'struck'>

/** 답은 빼고 근거만. 연습의 도움에 쓴다. */
export function helpOf(step: SolveStep, state: LogicState): Evidence & { message: string } {
  const { message, units, focusCells, focusDigits, links } = hintParts(step, state)[2]
  return { message, units, cells: focusCells, digits: focusDigits, links }
}

/** 결과까지 밝힌 근거 */
function proofOf(step: SolveStep, state: LogicState): Evidence {
  const { units, cells, links } = helpOf(step, state)
  return step.place ? { units, cells } : { units, cells: step.cells, digits: step.digits, links }
}

interface MarksProps {
  geometry: BoardGeometry
  state: LogicState
  evidence: Evidence
  struck?: readonly Elimination[]
}

export function EvidenceMarks({ geometry, state, evidence, struck = [] }: MarksProps) {
  const { units, links, cells = [], digits = 0 } = evidence
  const { rules, values, cands } = state
  const struckAt = (cell: number): number => struck.find(one => one.cell === cell)?.mask ?? 0
  return (
    <>
      <BoardMarks geometry={geometry} rules={rules} values={values} marks={{ units, links, struck }} />
      {/* 근거 숫자는 그 칸에 실제로 남은 것만 짚는다. 컬러링처럼 근거 칸에서 지우는 숫자는 취소선이 보이게 뺀다. */}
      {cells.map(cell => (
        <BoardMarks
          key={cell}
          geometry={geometry}
          rules={rules}
          values={values}
          marks={{ cells: [cell], digits: digits & cands[cell]! & ~struckAt(cell) }}
        />
      ))}
    </>
  )
}

interface StepBoardProps {
  label: string
  state: LogicState
  step: SolveStep
  struck?: readonly Elimination[]
}

/** 한 수의 근거와 결과를 보여 주는 보드 */
export function StepBoard({ label, state, step, struck = step.eliminations }: StepBoardProps) {
  const { place } = step
  const { values, cands, rules } = state
  return (
    <StaticBoard
      label={label}
      values={place ? values.with(place.cell, place.digit) : values}
      givens={values}
      notes={cands}
      rules={rules}
      cursor={place?.cell}
    >
      {geometry => (
        <EvidenceMarks
          geometry={geometry}
          state={state}
          evidence={proofOf(step, state)}
          struck={struck}
        />
      )}
    </StaticBoard>
  )
}
