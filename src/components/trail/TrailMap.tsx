import { techniqueOf } from '../../engine/techniques/index.ts'
import { t } from '../../i18n/index.ts'
import { type Station, statusText } from './stations.ts'
import { StationMark } from './StationMark.tsx'

const VIEW = { width: 820, height: 660 }
const SPOTS: readonly (readonly [number, number])[] = [
  [90, 540],
  [230, 560],
  [370, 530],
  [500, 560],
  [640, 525],
  [760, 412],
  [618, 320],
  [490, 310],
  [330, 290],
  [180, 235],
  [330, 110],
]
/** 크게 꺾이는 구간의 조절점. 도착하는 정거장 번호로 찾는다 */
const TURNS: Record<number, string> = { 5: '764,522', 6: '756,336', 9: '180,285', 10: '180,120' }

function legPath(to: number): string {
  const [a, b] = [SPOTS[to - 1]!, SPOTS[to]!]
  const middle = (a[0] + b[0]) / 2
  const curve = TURNS[to] ? `Q${TURNS[to]}` : `C${middle},${a[1]} ${middle},${b[1]}`
  return `M${a} ${curve} ${b}`
}

interface Props {
  stations: readonly Station[]
  /** 지금 서 있는 곳. 모두 지났으면 -1 */
  current: number
  selected: number
  onSelect(index: number): void
}

/** 넓은 화면에서는 길 위에, 좁은 화면에서는 세로 목록으로 놓이는 같은 단추들 */
export function TrailMap({ stations, current, selected, onSelect }: Props) {
  return (
    <nav className="trail-map" aria-label={t('trail.map.label')}>
      <svg viewBox={`0 0 ${VIEW.width} ${VIEW.height}`} aria-hidden="true">
        {stations.slice(1).map(({ technique, open }, i) => (
          <path
            key={technique}
            className={open && stations[i]!.open ? 'leg walked' : 'leg'}
            d={legPath(i + 1)}
          />
        ))}
      </svg>
      <ol>
        {stations.map((station, i) => {
          const { technique, open } = station
          const [x, y] = SPOTS[i]!
          const status = statusText(station)
          const names = ['stop', open && 'open', i === current && 'current']
          return (
            <li
              key={technique}
              className={names.filter(Boolean).join(' ')}
              style={{
                ['--x' as string]: `${(x / VIEW.width) * 100}%`,
                ['--y' as string]: `${(y / VIEW.height) * 100}%`,
              }}
            >
              <button
                aria-pressed={i === selected}
                aria-current={i === current ? 'step' : undefined}
                onClick={() => onSelect(i)}
              >
                <StationMark station={station} current={i === current} />
                <span className="stop-name">{techniqueOf(technique).name}</span>
                <span className="stop-status">
                  {i === current ? t('trail.map.here', { status }) : status}
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
