import { useEffect, useState, useSyncExternalStore } from 'react'
import type { FitPlan } from '../../engine/fit.ts'
import type { Difficulty } from '../../engine/types.ts'
import { loadFitPlan } from '../../state/fit.ts'
import { useSettingsStore } from '../../state/stores.ts'
import { supply } from '../../state/supply.ts'

/*
 * 시작을 누르면 나올 클래식 문제. 홈이 보이는 동안 미리 만들어 두고 옹이 수를 알려 준다.
 * 준비하지 못해도 시작할 때 다시 만들므로 여기서는 실패를 알리지 않는다.
 */

const onVisibility = (listener: () => void): (() => void) => {
  document.addEventListener('visibilitychange', listener)
  return () => document.removeEventListener('visibilitychange', listener)
}
const useHidden = (): boolean => useSyncExternalStore(onVisibility, () => document.hidden)

/** 직접 고른 등급의 예상 옹이 수. 아직 없으면 undefined */
export function useNextKnots(difficulty: Difficulty, on: boolean): number | undefined {
  const [found, setFound] = useState<{ difficulty: Difficulty; knots: number } | null>(null)
  const hidden = useHidden()
  useEffect(() => {
    if (hidden || !on) return
    let live = true
    const look = async (): Promise<void> => {
      const puzzle = await supply.peek(difficulty).catch(() => null)
      if (live && puzzle) setFound({ difficulty, knots: puzzle.knots })
    }
    void look()
    void supply.prepare(difficulty).then(look)
    return () => {
      live = false
    }
  }, [difficulty, hidden, on])
  return found?.difficulty === difficulty ? found.knots : undefined
}

export interface FitPick {
  /** 기록을 읽지 못했으면 null */
  plan: FitPlan | null
  knots?: number
  /** 판을 찾았거나, 끝내 찾지 못했다 */
  settled: boolean
}

/** 기록에 맞춰 고른 판. records가 새 값이 되면 기록이 바뀐 것으로 보고 다시 고른다. */
export function useFitPick(on: boolean, records: unknown): FitPick | null {
  const [pick, setPick] = useState<FitPick | null>(null)
  const hidden = useHidden()
  useEffect(() => {
    if (hidden || !on) return
    let live = true
    const look = async (plan: FitPlan, settled: boolean): Promise<void> => {
      const found = await supply.peekFit(plan).catch(() => null)
      if (live) setPick({ plan, knots: found?.puzzle.knots, settled: settled || !!found })
    }
    const choose = async (): Promise<void> => {
      const plan = await loadFitPlan()
      if (!live) return
      // 칭호까지 몇 판 남았는지도 맞춤이 고른 등급으로 센다.
      const { settings, update } = useSettingsStore.getState()
      if (settings.lastDifficulty !== plan.difficulty) {
        void update({ lastDifficulty: plan.difficulty })
      }
      await look(plan, false)
      await supply.prepareFit(plan).catch(() => {})
      await look(plan, true)
    }
    choose().catch(() => {
      if (live) setPick(last => last ?? { plan: null, settled: true })
    })
    return () => {
      live = false
    }
  }, [on, hidden, records])
  return pick
}
