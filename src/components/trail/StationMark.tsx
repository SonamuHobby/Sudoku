import { createRandom } from '../../engine/prng.ts'
import { ringPath, shapeAt } from '../rings/ringPath.ts'
import { doneCount, type Station } from './stations.ts'

/**
 * 정거장 그림. 색을 빼고 보아도 구분되도록 모양을 달리한다.
 * 닫힌 곳은 작은 점선 원, 열린 곳은 씨앗, 마친 만큼 자라는 단면, 통과한 곳은 껍질까지 두른 단면이다.
 */
export function StationMark({ station, current }: { station: Station; current: boolean }) {
  const { technique, open, done } = station
  const count = doneCount(station)
  const random = createRandom(`trail:${technique}`)
  const shape = Array.from({ length: 10 }, () => random() * 2 - 0.8)
  const wavy = (radius: number, bend = 1.4) =>
    ringPath(angle => radius + bend * shapeAt(shape, angle), 72)
  const radius = done.gate ? 33 : 14 + count * 6

  return (
    <svg className="station-mark" viewBox="-50 -50 100 100" fill="none" aria-hidden="true">
      {!done.gate && (
        <circle
          r={open ? 34 : 24}
          fill="var(--forest)"
          stroke="var(--on-forest-muted)"
          strokeWidth={open ? 2.5 : 3}
          strokeDasharray={open ? undefined : '5 7.600'}
        />
      )}
      {done.gate && <path d={wavy(37)} fill="var(--bark)" />}
      {count > 0 && <path d={wavy(radius)} fill="var(--wood)" />}
      {Array.from({ length: count }, (_, i) => (
        <path
          key={i}
          d={wavy((radius * (i + 1)) / (count + 0.7), 1.1)}
          stroke="var(--grain)"
          strokeWidth="1.8"
        />
      ))}
      {open && count === 0 && (
        <>
          <circle r="9" fill="var(--bark)" />
          <circle r="6" fill="var(--wood)" />
        </>
      )}
      {current && <circle r="46" stroke="var(--resin)" strokeWidth="4" />}
    </svg>
  )
}
