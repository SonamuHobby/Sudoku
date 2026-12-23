import type { CSSProperties } from 'react'
import type { Rules } from '../../engine/topology.ts'

export interface BoardGeometry {
  /** 줄마다 칸이 시작하는 위치(CSS px). 가로와 세로가 같다 */
  starts: number[]
  cell: number
  size: number
}

/** 보드 격자를 물리 픽셀 정수로 계산해 CSS px로 돌려준다. 계산식은 docs/04 2.2. */
export function boardGeometry(available: number, minCell: number, dpr: number): BoardGeometry {
  const thin = Math.max(1, Math.round(dpr))
  const box = Math.max(thin + 1, Math.round(2 * dpr))
  const outer = Math.max(box + 1, Math.round(2.5 * dpr))
  const lines = 2 * outer + 2 * box + 6 * thin
  const cell = Math.max(
    Math.ceil(minCell * dpr),
    Math.floor((Math.floor(available * dpr) - lines) / 9),
  )
  const starts: number[] = []
  let at = outer
  for (let i = 0; i < 9; i++) {
    starts.push(at / dpr)
    at += cell + (i % 3 === 2 ? box : thin)
  }
  return { starts, cell: cell / dpr, size: (9 * cell + lines) / dpr }
}

/** 보드 안 좌표가 가리키는 칸. 선 위는 앞 칸으로, 보드 밖은 가장 가까운 칸으로 본다. */
export function cellAt({ starts }: BoardGeometry, x: number, y: number): number {
  const index = (at: number): number => Math.max(0, starts.findLastIndex(start => at >= start))
  return index(y) * 9 + index(x)
}

type Kind = Rules['kind']

/** 칸 안에서 메모 3×3이 차지하는 자리(칸 크기에 대한 비율). 킬러는 위쪽에 합계를 적을 자리를 비운다. */
const noteArea = (kind: Kind): { left: number; top: number; width: number; height: number } =>
  kind === 'killer'
    ? { left: 0.09, top: 0.19, width: 0.82, height: 0.786 }
    : { left: 0.07, top: 0.06, width: 0.86, height: 0.88 }

/** 메모 숫자의 중심. 힌트 표시가 메모 위에 정확히 겹치게 한다. */
export function noteCenter(
  { starts, cell: size }: BoardGeometry,
  kind: Kind,
  cell: number,
  digit: number,
): [number, number] {
  const { left, top, width, height } = noteArea(kind)
  const [row, col] = [Math.floor((digit - 1) / 3), (digit - 1) % 3]
  return [
    starts[cell % 9]! + size * (left + (width * (col + 0.5)) / 3),
    starts[Math.floor(cell / 9)]! + size * (top + (height * (row + 0.5)) / 3),
  ]
}

/** 메모 하나가 차지하는 너비와 높이 */
export function noteSize({ cell: size }: BoardGeometry, kind: Kind): [number, number] {
  const { width, height } = noteArea(kind)
  return [(size * width) / 3, (size * height) / 3]
}

/** 칸 안에서 가리킨 메모 자리의 숫자. 메모 바깥은 가장 가까운 자리로 본다. */
export function candidateAt(
  { starts, cell: size }: BoardGeometry,
  kind: Kind,
  cell: number,
  x: number,
  y: number,
): number {
  const { left, top, width, height } = noteArea(kind)
  const third = (at: number, start: number, from: number, length: number): number =>
    Math.min(2, Math.max(0, Math.floor((((at - start) / size - from) / length) * 3)))
  const col = third(x, starts[cell % 9]!, left, width)
  return third(y, starts[Math.floor(cell / 9)]!, top, height) * 3 + col + 1
}

/** 보드 크기와 메모 자리를 CSS로 넘긴다. */
export function boardStyle({ size, cell }: BoardGeometry, kind: Kind): CSSProperties {
  const { left, top, width, height } = noteArea(kind)
  const inset = [top, 1 - left - width, 1 - top - height, left]
  return {
    width: size,
    height: size,
    ['--cell-px' as string]: `${cell}px`,
    ['--note-inset' as string]: inset.map(part => `${(part * 100).toFixed(1)}%`).join(' '),
  }
}
