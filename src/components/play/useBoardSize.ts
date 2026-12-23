import { type RefObject, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { boardGeometry, type BoardGeometry } from './boardGeometry.ts'

const MIN_CELL = 36
const MIN_CELL_LARGE_NOTES = 45

interface Space {
  width: number
  height: number
  dpr: number
}

/** 작업 영역 크기와 화면 배율에 맞춰 보드를 계산한다. 배치 수치는 play.css의 변수에서 읽는다. */
export function useBoardSize(
  desk: RefObject<HTMLElement | null>,
  largeNotes: boolean,
  zoomed: boolean,
): { geometry: BoardGeometry; canZoom: boolean } {
  const [space, setSpace] = useState<Space>({ width: 0, height: 0, dpr: 1 })

  useLayoutEffect(() => {
    const element = desk.current!
    const measure = (): void => {
      const style = getComputedStyle(element)
      const px = (name: string): number => parseFloat(style.getPropertyValue(name)) || 0
      const inner = element.clientWidth - px('padding-left') - px('padding-right')
      const next = {
        width: inner - px('--side'),
        height: window.innerHeight - px('--reserve'),
        dpr: window.devicePixelRatio || 1,
      }
      setSpace(old =>
        old.width === next.width && old.height === next.height && old.dpr === next.dpr ? old : next,
      )
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    window.addEventListener('resize', measure)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [desk])

  // 창 크기는 그대로인 채 배율이 다른 모니터로 옮긴 경우
  useEffect(() => {
    const query = window.matchMedia(`(resolution: ${space.dpr}dppx)`)
    const update = (): void => setSpace(old => ({ ...old, dpr: window.devicePixelRatio || 1 }))
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [space.dpr])

  return useMemo(() => {
    const { width, height, dpr } = space
    const wanted = largeNotes ? MIN_CELL_LARGE_NOTES : MIN_CELL
    // 높이가 모자라면 최소 칸 크기를 지키고 세로 스크롤을 허용한다. 너비는 넘기지 않는다.
    const minimum = boardGeometry(0, wanted, dpr)
    const available = Math.min(width, Math.max(height, minimum.size))
    const canZoom = minimum.size > width
    return {
      geometry: canZoom && zoomed ? minimum : boardGeometry(available, 16, dpr),
      canZoom,
    }
  }, [space, largeNotes, zoomed])
}
