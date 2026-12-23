import { memo } from 'react'
import { digitsFromMask, digitToBit } from '../../engine/bitmask.ts'
import { boxOf, colOf, rowOf } from '../../engine/topology.ts'

export const PEER = 1
export const SAME = 2
export const CURSOR = 4
export const MULTI = 8
export const CONFLICT = 16
export const WRONG = 32
export const BLOCKED = 64
/** 고른 칸에서 멀수록 줄의 강조를 옅게 한다 */
export const MID = 128
export const FAR = 256

const CLASSES: readonly [number, string][] = [
  [PEER, 'peer'],
  [MID, 'mid'],
  [FAR, 'far'],
  [BLOCKED, 'blocked'],
  [SAME, 'same'],
  [MULTI, 'multi'],
  [CURSOR, 'cursor'],
  [CONFLICT | WRONG, 'bad'],
]

const LINES = ['', 'down', 'up', 'cross']

interface Props {
  cell: number
  value: number
  notes: number
  given: boolean
  flags: number
  /** 메모에서 강조할 숫자. 없으면 0 */
  hit: number
  tabbable: boolean
  /** 방금 놓은 칸이면 보드 버전. 값이 바뀌면 놓는 움직임을 다시 재생한다 */
  pop: number
  x: number
  y: number
  size: number
  /** 대각선 판의 규칙선. 비트 1은 내려가는 선, 2는 올라가는 선 */
  diagonal?: number
  /** 이 칸에 걸린 변형 규칙. cellRules.ts의 ruleText */
  rule?: string
  /** 직접 도전에서 고른 후보. 도전 중이 아니면 undefined */
  picked?: number
}

export function cellLabel(
  cell: number,
  value: number,
  notes: number,
  given: boolean,
  flags: number,
  picked?: number,
  rule?: string,
): string {
  const place = `${rowOf(cell) + 1}행 ${colOf(cell) + 1}열, ${boxOf(cell) + 1}번 박스${rule ? `, ${rule}` : ''}`
  const content = value
    ? `${given ? '고정' : '입력'} 숫자 ${value}`
    : notes
      ? `빈 칸, ${picked === undefined ? '메모' : '후보'} ${digitsFromMask(notes).join(', ')}`
      : '빈 칸'
  const chosen = picked ? `, 고른 후보 ${digitsFromMask(picked).join(', ')}` : ''
  const conflict = flags & CONFLICT ? ', 규칙 충돌' : ''
  const wrong = flags & WRONG ? ', 정답과 다름' : ''
  return `${place}, ${content}${chosen}${conflict}${wrong}`
}

/** 바뀐 칸만 다시 그리도록 원시값만 받는다. */
export const SudokuCell = memo(function SudokuCell(props: Props) {
  const { cell, value, notes, given, flags, hit, tabbable, pop, x, y, size, diagonal = 0 } = props
  const { picked, rule } = props
  const names = CLASSES.filter(([flag]) => flags & flag).map(([, name]) => name)
  return (
    <div
      role="gridcell"
      data-cell={cell}
      className={['cell', given && 'given', LINES[diagonal], ...names].filter(Boolean).join(' ')}
      style={{ left: x, top: y, width: size, height: size }}
      tabIndex={tabbable ? 0 : -1}
      aria-label={cellLabel(cell, value, notes, given, flags, picked, rule)}
      aria-selected={(flags & (CURSOR | MULTI)) !== 0}
      aria-readonly={given}
      aria-invalid={(flags & (CONFLICT | WRONG)) !== 0}
    >
      {value ? (
        <span key={pop} className={pop ? 'digit pop' : 'digit'}>
          {value}
        </span>
      ) : (
        notes !== 0 && (
          <span className="notes">
            {[1, 2, 3, 4, 5, 6, 7, 8, 9].map(digit => (
              <span key={digit} className={digit === hit ? 'hit' : undefined}>
                {notes & digitToBit(digit) ? digit : ''}
              </span>
            ))}
          </span>
        )
      )}
    </div>
  )
})
