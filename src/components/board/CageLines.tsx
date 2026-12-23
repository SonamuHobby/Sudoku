import { memo } from 'react'
import type { Cage } from '../../engine/types.ts'
import type { BoardGeometry } from '../play/boardGeometry.ts'

/**
 * 케이지 하나의 테두리. 칸 경계보다 조금 안쪽에 그려 박스선과 겹치지 않게 한다.
 * 같은 케이지의 이웃 칸으로는 선을 이어 붙인다.
 */
export function cagePath(cells: readonly number[], geometry: BoardGeometry, inset: number): string {
  const has = (row: number, col: number): boolean =>
    row >= 0 && row < 9 && col >= 0 && col < 9 && cells.includes(row * 9 + col)
  const { starts, cell: size } = geometry
  let d = ''
  const line = (x1: number, y1: number, x2: number, y2: number): void => {
    d += `M${x1.toFixed(2)} ${y1.toFixed(2)}L${x2.toFixed(2)} ${y2.toFixed(2)}`
  }
  for (const cell of cells) {
    const [row, col] = [Math.floor(cell / 9), cell % 9]
    const [left, top] = [starts[col]!, starts[row]!]
    const [x0, x1] = [left + inset, left + size - inset]
    const [y0, y1] = [top + inset, top + size - inset]
    // 옆 칸으로 이어질 때 두 칸 사이의 선까지 건너간다.
    const nextX = col < 8 ? starts[col + 1]! + inset : x1
    const nextY = row < 8 ? starts[row + 1]! + inset : y1
    const [up, down] = [has(row - 1, col), has(row + 1, col)]
    const [before, after] = [has(row, col - 1), has(row, col + 1)]
    for (const [open, y, side] of [
      [up, y0, -1],
      [down, y1, 1],
    ] as const) {
      if (!open) line(x0, y, x1, y)
      // 오른쪽 이웃과 같은 쪽이 함께 막혀 있거나 안쪽 모서리이면 이음매를 잇는다.
      if (after && !(open && has(row + side, col + 1))) line(x1, y, nextX, y)
    }
    for (const [open, x, side] of [
      [before, x0, -1],
      [after, x1, 1],
    ] as const) {
      if (!open) line(x, y0, x, y1)
      if (down && !(open && has(row + 1, col + side))) line(x, y1, x, nextY)
    }
  }
  return d
}

/** 킬러의 케이지 테두리 */
export const CageLines = memo(function CageLines({
  geometry,
  cages,
  active,
}: {
  geometry: BoardGeometry
  cages: readonly Cage[]
  /** 진하게 그릴 케이지 id */
  active?: readonly number[]
}) {
  const inset = Math.max(1.5, geometry.cell * 0.045)
  return (
    <svg className="cages" viewBox={`0 0 ${geometry.size} ${geometry.size}`} aria-hidden="true">
      {cages.map(({ id, cells }) => (
        <path
          key={id}
          className={active?.includes(id) ? 'cage active' : 'cage'}
          d={cagePath(cells, geometry, inset)}
        />
      ))}
    </svg>
  )
})

/** 케이지의 합. 첫 칸 왼쪽 위에 적으며, 근거 표시가 가리지 않도록 그 위에 그린다. */
export const CageSums = memo(function CageSums({
  geometry,
  cages,
}: {
  geometry: BoardGeometry
  cages: readonly Cage[]
}) {
  // 휴대폰에서도 메모의 첫 줄과 겹치지 않는 값이다.
  const font = Math.max(11, geometry.cell * 0.2)
  return (
    <svg className="cages" viewBox={`0 0 ${geometry.size} ${geometry.size}`} aria-hidden="true">
      {cages.map(({ id, sum, cells }) => {
        const first = Math.min(...cells)
        const [x, y] = [geometry.starts[first % 9]!, geometry.starts[Math.floor(first / 9)]!]
        const width = String(sum).length * font * 0.6 + 3
        return (
          <g key={id}>
            <rect x={x} y={y} width={width} height={font * 0.76} />
            <text x={x + 2} y={y + font * 0.75} fontSize={font}>
              {sum}
            </text>
          </g>
        )
      })}
    </svg>
  )
})
