import { useEffect, useMemo, useRef, useState } from 'react'
import { digitsFromMask, digitToBit, singleBitToDigit } from '../../engine/bitmask.ts'
import { josa } from '../../engine/explain.ts'
import { type Drill, drillState, type DrillVerdict, judgeDrill } from '../../engine/practice.ts'
import { techniqueOf } from '../../engine/techniques/index.ts'
import type { Elimination } from '../../engine/types.ts'
import { cellName } from '../common/text.ts'
import { EvidenceMarks, helpOf, StepBoard } from '../guide/evidence.tsx'
import { BoardField } from './BoardField.tsx'
import { DigitPad } from './DigitPad.tsx'

interface Props {
  drill: Drill
  /** 문제 위에 적을 설명. 숲길의 배우기에서 쓴다 */
  intro?: string
  /** 처음 확인했을 때 한 번만 부른다 */
  onFirstCheck(firstTry: boolean, assisted: boolean): void
  onCorrect(): void
  /** 답을 본 뒤에 이어질 단추 */
  next: { label: string; onClick(): void }
  /** 맞혀야 끝나는 문제. 틀리면 다시 풀기를 먼저 권한다 */
  mustSolve?: boolean
}

/** 연습 문제 하나. 놓을 숫자나 지울 후보를 고르고 확인한다. */
export function Question(props: Props) {
  const { drill, intro, onFirstCheck, onCorrect, next, mustSolve = false } = props
  const { state, example } = useMemo(() => {
    const state = drillState(drill)
    return { state, example: techniqueOf(drill.technique).find(state).next().value! }
  }, [drill])
  const { values, cands } = state
  const { name } = techniqueOf(drill.technique)
  const placing = example.place !== undefined

  const [cursor, setCursor] = useState(() => values.indexOf(0))
  // 놓는 문제에서는 숫자 하나, 지우는 문제에서는 칸마다 고른 후보
  const [picks, setPicks] = useState<readonly Elimination[]>([])
  const [helped, setHelped] = useState(false)
  const [verdict, setVerdict] = useState<DrillVerdict | null>(null)
  const [empty, setEmpty] = useState(false)
  const checked = useRef(false)
  const field = useRef<HTMLDivElement>(null)
  const after = useRef<HTMLButtonElement>(null)

  const settled = verdict !== null && verdict.status !== 'partial'
  useEffect(() => {
    if (settled) after.current?.focus()
    else field.current?.focus({ preventScroll: true })
  }, [settled])

  const maskAt = (cell: number): number => picks.find(pick => pick.cell === cell)?.mask ?? 0
  const change = (cell: number, mask: number): void => {
    const others = placing ? [] : picks.filter(pick => pick.cell !== cell)
    setPicks(mask ? [...others, { cell, mask }] : others)
    setVerdict(null)
    setEmpty(false)
  }
  const pick = (cell: number, digit: number): void => {
    const bit = digitToBit(digit)
    if (!(cands[cell]! & bit)) return
    const now = maskAt(cell)
    change(cell, placing ? (now === bit ? 0 : bit) : now ^ bit)
  }
  const check = (): void => {
    const [first] = picks
    // 아무것도 고르지 않은 확인은 시도로 세지 않는다.
    if (!first) return setEmpty(true)
    const { cell, mask } = first
    const answer = placing ? { cell, digit: singleBitToDigit(mask) } : [...picks]
    const result = judgeDrill(drill, answer)
    setVerdict(result)
    if (!checked.current) {
      checked.current = true
      onFirstCheck(result.status === 'correct', helped)
    }
    if (result.status === 'correct') onCorrect()
  }
  const describe = (cell: number): string => {
    if (values[cell]) return `${cellName(cell)}, ${values[cell]}`
    const chosen = digitsFromMask(maskAt(cell)).join(', ')
    const picked = chosen && (placing ? `, ${chosen} 고름` : `, 지울 후보로 고른 숫자 ${chosen}`)
    return `${cellName(cell)}, 후보 ${digitsFromMask(cands[cell]!).join(', ')}${picked}`
  }

  const [placed] = placing ? picks : []
  const help = helped ? helpOf(example, state) : null
  return (
    <div className="bench">
      <div className="bench-text">
        <h2>{name}</h2>
        {intro && <p>{intro}</p>}
        <p className="bench-ask">
          {placing
            ? `${josa(name, '으로', '로')} 숫자가 정해지는 칸을 찾아 그 숫자를 놓아 보세요.`
            : `${josa(name, '으로', '로')} 지울 수 있는 후보를 모두 골라 보세요.`}
        </p>
      </div>

      <div className="bench-board">
        {settled ? (
          <StepBoard label={`${name} 풀이`} state={state} step={verdict.step} />
        ) : (
          <BoardField
            ref={field}
            label={`${name} 문제. 방향키로 칸을 옮기고 숫자 키로 ${placing ? '숫자를 놓습니다' : '지울 후보를 고릅니다'}. 엔터 키로 확인합니다.`}
            values={placed ? values.with(placed.cell, singleBitToDigit(placed.mask)) : values}
            givens={values}
            notes={cands}
            cursor={cursor}
            describe={describe}
            onCursor={setCursor}
            onDigit={digit => pick(cursor, digit)}
            onNote={pick}
            onErase={() => change(cursor, 0)}
            onEnter={check}
          >
            {geometry => (
              <EvidenceMarks
                geometry={geometry}
                state={state}
                evidence={help ?? {}}
                struck={placing ? [] : picks}
              />
            )}
          </BoardField>
        )}
      </div>

      <div className="bench-side">
        <div className="bench-result" aria-live="polite">
          {empty && <p>{placing ? '놓을 숫자를 먼저 골라 주세요.' : '지울 후보를 먼저 골라 주세요.'}</p>}
          {verdict?.status === 'partial' && <p>{verdict.message}</p>}
          {verdict?.status === 'correct' && (
            <>
              <h3>맞습니다</h3>
              <p>{verdict.message}</p>
            </>
          )}
          {verdict?.status === 'wrong' && (
            <>
              <h3>{josa(name, '으로', '로')} 설명되지 않는 답입니다</h3>
              <p>이 보드에서는 이렇게 찾을 수 있습니다. {verdict.message}</p>
            </>
          )}
          {!settled && help && <p>{help.message}</p>}
        </div>
        {settled ? (
          <div className="bench-actions">
            {verdict.status === 'wrong' && mustSolve ? null : (
              <button ref={after} className="button main" onClick={next.onClick}>
                {next.label}
              </button>
            )}
            {verdict.status === 'wrong' && (
              <button
                ref={mustSolve ? after : undefined}
                className={mustSolve ? 'button main' : 'button sub'}
                onClick={() => {
                  setPicks([])
                  setVerdict(null)
                }}
              >
                다시 풀어 보기
              </button>
            )}
          </div>
        ) : (
          <>
            <DigitPad
              enabled={digit => (cands[cursor]! & digitToBit(digit)) !== 0}
              picked={digit => (maskAt(cursor) & digitToBit(digit)) !== 0}
              onDigit={digit => pick(cursor, digit)}
            />
            <div className="bench-actions">
              <button className="button main" onClick={check}>
                확인
              </button>
              {!helped && (
                <button className="button sub" onClick={() => setHelped(true)}>
                  도움 보기
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
