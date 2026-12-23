import { memo, useMemo } from 'react'
import { ringShape } from '../../engine/gameAnalysis.ts'
import { coarsen, ringPath, shapeAt, TAU } from './ringPath.ts'

interface Props {
  placedAt: readonly (number | null)[]
  blanks: number
}

const LINES = [-3, -2, -1, 0, 1, 2, 3]

/** 이번 판에서 자라는 작은 나이테. 맞고 틀림과 관계없이 채운 칸 수만큼만 자란다. */
export const LiveRing = memo(function LiveRing({ placedAt, blanks }: Props) {
  const paths = useMemo(() => {
    const times = placedAt.filter(at => at !== null)
    if (!times.length || !blanks) return []
    const share = times.length / blanks
    const shape = coarsen(ringShape(times), Math.max(4, Math.round(20 * share)))
    const end = TAU * share
    return LINES.map(line =>
      ringPath(a => 34 + line * 4.6 + 2.2 * shapeAt(shape, (a / end) * TAU), 200, 0, end),
    )
  }, [placedAt, blanks])

  return (
    <svg className="live-ring" viewBox="-60 -60 120 120" fill="none" aria-hidden="true">
      <circle r="34" stroke="var(--line)" strokeWidth="34" strokeOpacity="0.55" />
      {paths.map((d, i) => (
        <path
          key={i}
          d={d}
          stroke="var(--accent)"
          strokeWidth={LINES[i]! % 2 ? 1.1 : 1.8}
          strokeLinecap="round"
        />
      ))}
    </svg>
  )
})
