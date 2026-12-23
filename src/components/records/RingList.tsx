import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { useNav } from '../../state/nav.ts'
import { repository } from '../../state/stores.ts'
import type { RingRecord } from '../../storage/types.ts'
import { dayText, durationText } from '../common/text.ts'
import { TreeRings } from '../rings/TreeRings.tsx'
import { weekdayText } from './dates.ts'
import { endDate, helpText, ringLines, rowTitle } from './ringText.ts'
import { Unread } from './Unread.tsx'
import { useRecord } from './useRecord.ts'

/** 다시 보기로 들어간 판. 돌아왔을 때 보던 해와 줄로 되돌린다. */
let lastOpened: string | null = null

const loadRings = (): Promise<RingRecord[]> => repository.getRings({ from: '0000', to: '9999' })

/** 나무 그림과 같은 내용을 해마다 한 줄씩 적은 목록 */
export function RingList() {
  const { data, failed, retry } = useRecord(loadRings)
  if (failed) return <Unread onRetry={retry} />
  if (!data) return null
  if (!data.length) {
    return (
      <p className="empty">
        아직 완주한 판이 없습니다. 한 판을 풀 때마다 여기에 한 줄씩 쌓이고, 홈의 나무에도 나이테가
        한 줄 생깁니다.
      </p>
    )
  }
  return <Years rings={data} />
}

function Years({ rings }: { rings: readonly RingRecord[] }) {
  const years = useMemo(
    () => [...new Set(rings.map(ring => endDate(ring).slice(0, 4)))].reverse(),
    [rings],
  )
  const [year, setYear] = useState(() => {
    const opened = rings.find(ring => ring.id === lastOpened)
    return opened ? endDate(opened).slice(0, 4) : years[0]!
  })
  const [selected, setSelected] = useState<number | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const shown = useMemo(() => rings.filter(ring => endDate(ring).startsWith(year)), [rings, year])

  useEffect(() => {
    if (!lastOpened) return
    const button = list.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(lastOpened)}"]`)
    lastOpened = null
    button?.focus({ preventScroll: true })
    button?.scrollIntoView({ block: 'center' })
  }, [])

  const months = useMemo(() => {
    const groups = new Map<string, { ring: RingRecord; index: number }[]>()
    shown.forEach((ring, index) => {
      const month = endDate(ring).slice(0, 7)
      groups.set(month, [{ ring, index }, ...(groups.get(month) ?? [])])
    })
    return [...groups].reverse()
  }, [shown])
  const pure = shown.filter(ring => !ring.hintsUsed).length
  const ring = selected === null ? undefined : shown[selected]

  return (
    <div className="rings">
      <div className="rings-side">
        <TreeRings
          rings={shown}
          snug
          selected={selected}
          onSelect={setSelected}
          valueText={ring && ringLines(ring).join('. ')}
        />
        <p>
          <strong>{ring ? ringLines(ring)[0] : `${year}년에 완주한 ${shown.length}판`}</strong>
          <span>
            {ring
              ? ringLines(ring)[1]
              : pure
                ? `진한 줄은 힌트 없이 푼 판이고, 모두 ${pure}판입니다.`
                : '힌트 없이 푼 판은 더 진한 줄로 남습니다.'}
          </span>
        </p>
        {years.length > 1 && (
          <div className="years" role="group" aria-label="연도">
            {years.map(one => (
              <button
                key={one}
                aria-pressed={one === year}
                onClick={() => {
                  setSelected(null)
                  setYear(one)
                }}
              >
                {one}년
              </button>
            ))}
          </div>
        )}
      </div>
      <div ref={list}>
        {months.map(([month, items]) => (
          <section key={month} className="month">
            <h2>
              {Number(month.slice(5))}월 <span>{items.length}판</span>
            </h2>
            <ul>
              {items.map(({ ring: one, index }) => (
                <Row
                  key={one.id}
                  ring={one}
                  index={index}
                  selected={index === selected}
                  onPoint={setSelected}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  )
}

interface RowProps {
  ring: RingRecord
  index: number
  selected: boolean
  onPoint(index: number | null): void
}

const Row = memo(function Row({ ring, index, selected, onPoint }: RowProps) {
  const go = useNav(state => state.go)
  const date = endDate(ring)
  const open = (): void => {
    lastOpened = ring.id
    go({ name: 'replay', gameId: ring.id })
  }
  return (
    <li
      className={selected ? 'ring-row selected' : 'ring-row'}
      onPointerEnter={() => onPoint(index)}
      onPointerLeave={() => onPoint(null)}
    >
      <span className="ring-day">
        {Number(date.slice(8))}일 {weekdayText(date).slice(0, 1)}
      </span>
      <strong>{rowTitle(ring)}</strong>
      <span className="ring-time tnum">{durationText(ring.elapsedMs)}</span>
      <span className="ring-help">
        {helpText(ring)}
        {ring.knotCount > 0 && `, 옹이 ${ring.knotCount}개`}
      </span>
      <button
        data-id={ring.id}
        aria-label={`${dayText(date)} ${rowTitle(ring)} 다시 보기`}
        onClick={open}
      >
        다시 보기
      </button>
    </li>
  )
})
