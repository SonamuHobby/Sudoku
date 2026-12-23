import { digitsFromMask } from '../../engine/bitmask.ts'
import type { HintLink } from '../../engine/coachTypes.ts'
import type { Rules } from '../../engine/topology.ts'
import type { Elimination, Values } from '../../engine/types.ts'
import { type BoardGeometry, noteCenter, noteSize } from '../play/boardGeometry.ts'

export interface Marks {
  /** 테두리를 두를 유닛(Rules.units 인덱스) */
  units?: readonly number[]
  /** 이중 테두리를 두를 근거 칸 */
  cells?: readonly number[]
  /** 빈 근거 칸에 적어 줄 숫자의 비트. 메모가 없어도 보인다 */
  digits?: number
  links?: readonly HintLink[]
  /** 지워진 후보. 취소선과 점선 테두리로 표시한다 */
  struck?: readonly Elimination[]
}

const at = (geometry: BoardGeometry, cell: number): [number, number] => [
  geometry.starts[cell % 9]!,
  geometry.starts[Math.floor(cell / 9)]!,
]
const middle = (geometry: BoardGeometry, cell: number): [number, number] => {
  const [x, y] = at(geometry, cell)
  return [x + geometry.cell / 2, y + geometry.cell / 2]
}

/** 두 원의 가장자리에서 가장자리까지만 잇는다. 숫자를 가로지르지 않는다. */
function linkLine(geometry: BoardGeometry, link: HintLink, radius: number) {
  const [x1, y1] = middle(geometry, link.from)
  const [x2, y2] = middle(geometry, link.to)
  const length = Math.hypot(x2 - x1, y2 - y1)
  if (length <= radius * 2) return null
  const [dx, dy] = [((x2 - x1) / length) * radius, ((y2 - y1) / length) * radius]
  return { x1: x1 + dx, y1: y1 + dy, x2: x2 - dx, y2: y2 - dy }
}

/** 보드 위의 근거 표시. 같은 내용을 옆의 글이 전달하므로 스크린리더에는 숨긴다. */
export function BoardMarks({
  geometry,
  rules,
  values,
  marks,
}: {
  geometry: BoardGeometry
  rules: Rules
  values: Values
  marks: Marks
}) {
  const { units = [], cells = [], digits = 0, links = [], struck = [] } = marks
  const { cell: size } = geometry
  const ring = size * 0.46
  const gap = Math.max(3, size * 0.05)
  const dot = Math.max(7.5, size * 0.135)
  // 이웃한 후보를 함께 지울 때 취소선끼리 겹치지 않게 메모 한 자리를 넘지 않는다.
  const [halfX, halfY] = noteSize(geometry, rules.kind).map(side => Math.min(dot, side / 2))
  const shown = digitsFromMask(digits)
  return (
    <svg className="marks" viewBox={`0 0 ${geometry.size} ${geometry.size}`} aria-hidden="true">
      {units.map(unit =>
        // 대각선은 이어진 사각형이 아니므로 칸마다 두른다.
        unit < 27 ? (
          <UnitFrame key={unit} geometry={geometry} cells={rules.units[unit]!} />
        ) : (
          rules.units[unit]!.map(cell => <UnitFrame key={cell} geometry={geometry} cells={[cell]} />)
        ),
      )}
      {links.map(link => {
        const line = linkLine(geometry, link, ring)
        return (
          line && (
            <line
              key={`${link.from}-${link.to}`}
              className={link.strong ? 'mark-link' : 'mark-link weak'}
              {...line}
            />
          )
        )
      })}
      {cells.map(cell => {
        const [left, top] = at(geometry, cell)
        // 메모가 있는 칸에서도 숫자를 가리지 않도록 칸 가장자리를 따라 두 겹으로 두른다.
        const frame = (inset: number) => (
          <rect
            x={left + inset}
            y={top + inset}
            width={size - inset * 2}
            height={size - inset * 2}
            rx={size * 0.24 - inset}
          />
        )
        return (
          <g key={cell} className="mark-focus">
            {frame(1.5)}
            {frame(1.5 + gap)}
            {/* 이미 놓인 숫자는 그 숫자가 근거다. 위에 겹쳐 적지 않는다. */}
            {(values[cell] ? [] : shown).map(digit => {
              const [x, y] = noteCenter(geometry, rules.kind, cell, digit)
              return (
                <g key={digit} className="mark-digit">
                  <circle cx={x} cy={y} r={dot} />
                  <text x={x} y={y} fontSize={dot * 1.5}>
                    {digit}
                  </text>
                </g>
              )
            })}
          </g>
        )
      })}
      {struck.flatMap(({ cell, mask }) =>
        digitsFromMask(mask).map(digit => {
          const [x, y] = noteCenter(geometry, rules.kind, cell, digit)
          return (
            <g key={`${cell}-${digit}`} className="mark-struck">
              <rect x={x - halfX!} y={y - halfY!} width={halfX! * 2} height={halfY! * 2} rx={3} />
              <text x={x} y={y} fontSize={dot * 1.5}>
                {digit}
              </text>
              <line
                x1={x - halfX! * 0.8}
                y1={y + halfY! * 0.6}
                x2={x + halfX! * 0.8}
                y2={y - halfY! * 0.6}
              />
            </g>
          )
        }),
      )}
    </svg>
  )
}

function UnitFrame({ geometry, cells }: { geometry: BoardGeometry; cells: readonly number[] }) {
  const [x, y] = at(geometry, cells[0]!)
  const [right, bottom] = at(geometry, cells.at(-1)!)
  return (
    <rect
      className="mark-unit"
      x={x}
      y={y}
      width={right + geometry.cell - x}
      height={bottom + geometry.cell - y}
      rx={3}
    />
  )
}
