import { type KeyboardEvent, memo, type PointerEvent, useMemo } from 'react'
import { t } from '../../i18n/index.ts'
import type { RingRecord } from '../../storage/types.ts'
import { DIFFICULTIES } from '../common/text.ts'
import { coarsen, ringPath, shapeAt, TAU } from './ringPath.ts'

const POINTS = 240
const CORE = 14
const MAX_RADIUS = 430
/** 난이도별 한 줄의 폭. 판이 적을 때는 MAX_SCALE배까지 두껍게 그린다. */
const WIDTHS = [4.6, 5.4, 6.4, 7.4, 8.4]
const MAX_SCALE = 2.4
/** 줄 간격이 이 배율보다 좁아지면 선도 함께 가늘게 그려 결이 뭉치지 않게 한다. */
const FULL_STROKE = 0.55

const maxOf = (list: Float64Array): number => list.reduce((a, b) => Math.max(a, b), 0)
const at = (line: Float64Array) => (angle: number) => line[Math.round((angle / TAU) * POINTS)]!

/** 완주한 순서대로 안쪽부터 쌓는다. 다음 줄은 앞 줄의 굴곡 위에 더한다. */
function growTree(rings: readonly RingRecord[]): { lines: Float64Array[]; stroke: number } {
  const widths = rings.map(ring => WIDTHS[DIFFICULTIES.indexOf(ring.difficulty)]!)
  const total = widths.reduce((sum, width) => sum + width, 0)
  const scale = Math.min(MAX_SCALE, (MAX_RADIUS - CORE) / total)
  const edge = new Float64Array(POINTS + 1).fill(CORE)
  const lines = rings.map((ring, i) => {
    const shape = coarsen(ring.ring, 14)
    for (let k = 0; k <= POINTS; k++) {
      const angle = (k / POINTS) * TAU
      const bend = 1 + 0.42 * shapeAt(shape, angle) + 0.12 * Math.sin(angle + 1)
      edge[k]! += widths[i]! * scale * bend
    }
    return Float64Array.from(edge)
  })
  const shrink = Math.min(1, MAX_RADIUS / maxOf(edge))
  return {
    lines: lines.map(line => line.map(radius => radius * shrink)),
    stroke: Math.min(1, (scale * shrink) / FULL_STROKE),
  }
}

interface Props {
  rings: readonly RingRecord[]
  /** 나무가 그림 칸을 꽉 채우게 그린다 */
  snug?: boolean
  /** 강조할 줄 */
  selected?: number | null
  /** 넣으면 줄을 가리키거나 방향키로 고를 수 있다 */
  onSelect?(index: number | null): void
  /** 고른 줄을 읽어 줄 말 */
  valueText?: string
}

/** 완주한 판이 쌓인 나무 단면. 같은 내용을 옆의 글과 기록의 목록이 전달한다. */
export const TreeRings = memo(function TreeRings(props: Props) {
  const { rings, snug, selected = null, onSelect, valueText } = props
  const tree = useMemo(() => growTree(rings), [rings])
  const { lines } = tree
  const last = lines.at(-1)
  const wood = useMemo(() => {
    if (!last) return null
    const edge = at(last)
    // 어린 나무의 껍질은 얇고 매끈하다.
    const rough = Math.min(1, (maxOf(last) / MAX_RADIUS) * 2)
    const bark = (a: number): number =>
      edge(a) +
      9 +
      6 * rough +
      rough * (2.2 * Math.sin(a * 9 + 1) + 1.6 * Math.sin(a * 17) + Math.sin(a * 37))
    return (
      <>
        <path d={ringPath(bark)} fill="var(--bark)" />
        <path d={ringPath(a => edge(a) + 4)} fill="var(--wood)" />
        {lines.map((line, i) => (
          <path
            key={rings[i]!.id}
            d={ringPath(at(line))}
            stroke="var(--grain)"
            strokeWidth={(rings[i]!.hintsUsed ? 1.1 : 2.1) * tree.stroke}
            strokeOpacity={rings[i]!.hintsUsed ? 0.42 : 0.88}
          />
        ))}
      </>
    )
  }, [rings, lines, last, tree.stroke])

  if (!last) {
    return (
      <svg className="tree" viewBox="-190 -190 380 380" fill="none" aria-hidden="true">
        {[48, 86].map(r => (
          <circle
            key={r}
            r={r}
            pathLength={r}
            stroke="var(--forest-line)"
            strokeWidth="1.2"
            strokeDasharray="0.3 0.7"
          />
        ))}
        <circle r="13" fill="var(--bark)" />
        <circle r="9.500" fill="var(--wood)" />
        <circle r="3" fill="var(--grain)" />
      </svg>
    )
  }

  /** 가리킨 자리에서 가장 가까운 줄. 선이 가늘어도 고를 수 있게 선 위가 아니어도 된다. */
  const point = (event: PointerEvent<SVGSVGElement>): void => {
    const matrix = event.currentTarget.getScreenCTM()
    if (!matrix) return
    const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
    const angle = (Math.atan2(x, -y) + TAU) % TAU
    const radius = Math.hypot(x, y)
    const gap = (line: Float64Array): number => Math.abs(at(line)(angle) - radius)
    const nearest = lines.reduce((best, line, i) => (gap(line) < gap(lines[best]!) ? i : best), 0)
    onSelect!(radius > at(last)(angle) + 18 ? null : nearest)
  }
  const press = (event: KeyboardEvent): void => {
    const now = selected ?? lines.length - 1
    const next = {
      ArrowLeft: now - 1,
      ArrowDown: now - 1,
      ArrowRight: now + 1,
      ArrowUp: now + 1,
      PageDown: now - 10,
      PageUp: now + 10,
      Home: 0,
      End: lines.length - 1,
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    onSelect!(Math.min(lines.length - 1, Math.max(0, next)))
  }

  // 판이 적을 때도 나무가 보이도록 보는 범위를 나무 크기에 맞춰 좁힌다.
  const radius = maxOf(last)
  const view = snug ? Math.max(90, radius + 22) : Math.min(500, Math.max(190, radius * 1.7))
  return (
    <svg
      className="tree"
      viewBox={`${-view} ${-view} ${view * 2} ${view * 2}`}
      // 큰 나무일수록 왼쪽으로 옮겨 오른쪽 글과 겹치지 않게 한다.
      style={{ '--size': radius / MAX_RADIUS } as object}
      fill="none"
      {...(onSelect
        ? {
            role: 'slider',
            tabIndex: 0,
            'aria-label': t('rings.pick'),
            'aria-valuemin': 1,
            'aria-valuemax': lines.length,
            'aria-valuenow': (selected ?? lines.length - 1) + 1,
            'aria-valuetext': valueText,
            onPointerMove: point,
            onPointerDown: point,
            // 손가락을 떼도 고른 줄의 설명은 남겨 둔다.
            onPointerLeave: (event: PointerEvent) =>
              event.pointerType !== 'touch' && onSelect(null),
            onFocus: () => selected === null && onSelect(lines.length - 1),
            onBlur: () => onSelect(null),
            onKeyDown: press,
          }
        : { 'aria-hidden': true })}
    >
      {wood}
      {selected !== null && lines[selected] && (
        <path className="ring-selected" d={ringPath(at(lines[selected]))} />
      )}
    </svg>
  )
})
