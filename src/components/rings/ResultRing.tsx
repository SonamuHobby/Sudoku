import { memo, useMemo } from 'react'
import type { Knot } from '../../storage/types.ts'
import { ringPath, shapeAt, TAU } from './ringPath.ts'

const LINES = [-5, -4, -3, -2, -1, 0, 1, 2, 3, 4]
const STAGGER = 45
/** 결 한 줄이 한 바퀴 도는 시간. result.css의 draw-grain과 같아야 한다. */
const TURN = 1500
/** 나이테가 완성되는 때. 도장은 그다음에 찍는다. */
export const RING_MS = (LINES.length - 1) * STAGGER + TURN

/** 결이 한 바퀴의 share만큼 그려지는 때(0~1). cubic-bezier(.2,.8,.2,1)의 역함수다. */
function easeTime(share: number): number {
  const bezier = (u: number, a: number, b: number): number =>
    3 * (1 - u) ** 2 * u * a + 3 * (1 - u) * u ** 2 * b + u ** 3
  let [low, high] = [0, 1]
  for (let i = 0; i < 20; i++) {
    const mid = (low + high) / 2
    if (bezier(mid, 0.8, 1) < share) low = mid
    else high = mid
  }
  return bezier(low, 0.2, 0.2)
}

/** 두 각도 사이의 거리(0~π) */
const gap = (a: number, b: number): number => {
  const d = Math.abs(a - b) % TAU
  return Math.min(d, TAU - d)
}

interface Props {
  shape: readonly number[]
  knots: readonly Knot[]
}

/**
 * 완성한 보드를 감싸는 이번 판의 나이테. 오래 걸린 칸일수록 결이 바깥으로 부풀고, 옹이에서는 결이 갈라진다.
 * 번호는 옆의 글과 짝을 이룬다. 도움을 받은 옹이는 속을 비워 그린다.
 */
export const ResultRing = memo(function ResultRing({ shape, knots }: Props) {
  const { bark, wood, grains, marks } = useMemo(() => {
    const angles = knots.map(({ index }) => (index / shape.length) * TAU)
    const line = (j: number) => (a: number) => {
      const base = 290 + j * 9.5 + (8 + j * 0.8) * shapeAt(shape, a)
      // 옹이 바로 안팎의 결일수록 크게 비켜 간다.
      const away = j + 0.5
      const push = Math.sign(away) * Math.max(0, 23 - Math.abs(away) * 4)
      return angles.reduce((r, knot) => r + push * Math.exp(-(gap(a, knot) ** 2) / 0.016), base)
    }
    const outer = line(5)
    return {
      bark: ringPath(a => outer(a) + 10 + 2 * Math.sin(a * 31), 480),
      wood: ringPath(a => outer(a) + 1, 480),
      grains: LINES.map(j => ringPath(line(j), 480)),
      marks: angles.map(angle => {
        const r = 290 - 0.5 * 9.5 + 8 * shapeAt(shape, angle)
        return {
          x: r * Math.sin(angle),
          y: -r * Math.cos(angle),
          turn: (angle / TAU) * 360,
          delay: (LINES.length - 1) * STAGGER + TURN * easeTime(angle / TAU),
        }
      }),
    }
  }, [shape, knots])

  return (
    <svg viewBox="-370 -370 740 740" fill="none" aria-hidden="true">
      <path d={bark} fill="var(--bark)" />
      <path d={wood} fill="var(--wood)" />
      {grains.map((d, i) => (
        <path
          key={i}
          className="grain"
          d={d}
          pathLength={1}
          stroke="var(--grain)"
          strokeWidth={LINES[i]! % 2 ? 1.5 : 2.5}
          strokeOpacity={LINES[i]! % 2 ? 0.6 : 0.9}
          style={{ animationDelay: `${i * STAGGER}ms` }}
        />
      ))}
      {marks.map(({ x, y, turn, delay }, i) => (
        <g key={i} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}>
          <g
            className={knots[i]!.assisted ? 'knot assisted' : 'knot'}
            style={{ animationDelay: `${Math.round(delay)}ms` }}
          >
            <g transform={`rotate(${turn.toFixed(1)})`}>
              <ellipse className="knot-ring" rx="31" ry="18" />
              <ellipse className="knot-ring" rx="22" ry="15" />
            </g>
            <circle className="knot-heart" r="12" />
            <text className="knot-number">{i + 1}</text>
          </g>
        </g>
      ))}
    </svg>
  )
})
