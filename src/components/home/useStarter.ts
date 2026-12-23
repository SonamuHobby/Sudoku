import { useCallback, useEffect, useRef, useState } from 'react'
import { DamagedGameError } from '../../state/startGame.ts'
import { supply } from '../../state/supply.ts'
import { CancelledError } from '../../state/workerClient.ts'

/** 이만큼 기다려도 새 문제가 없으면 준비된 문제로 시작할지 묻는다 */
const SLOW_MS = 1500

export interface Waiting {
  /** 어느 단추로 시작했는지 */
  key: string
  /** 문제를 만드는 데 오래 걸리고 있다 */
  slow: boolean
}

export interface Starter {
  waiting: Waiting | null
  /** 문제를 준비하지 못했다. damaged는 기록이 손상돼 열지 못한 판의 id */
  failure: { key: string; damaged?: string } | null
  run(key: string, start: () => Promise<unknown> | void): Promise<void>
  cancel(): void
}

/** 새 판을 여는 동안의 기다림과 실패를 맡는다. 홈, 완주, 기록 화면이 함께 쓴다. */
export function useStarter(): Starter {
  const [waiting, setWaiting] = useState<Waiting | null>(null)
  const [failure, setFailure] = useState<Starter['failure']>(null)
  const latest = useRef(0)

  const cancel = useCallback((): void => {
    latest.current++
    supply.cancel()
    setWaiting(null)
  }, [])
  // 다른 화면으로 간 뒤에 늦게 나온 문제가 갑자기 열리지 않게 한다.
  useEffect(() => () => supply.cancel(), [])

  const run = useCallback(async (key: string, start: () => Promise<unknown> | void) => {
    const turn = ++latest.current
    const mine = (): boolean => latest.current === turn
    setFailure(null)
    setWaiting({ key, slow: false })
    const timer = setTimeout(() => mine() && setWaiting({ key, slow: true }), SLOW_MS)
    try {
      await start()
    } catch (error) {
      if (!mine() || error instanceof CancelledError) return
      setFailure({ key, damaged: error instanceof DamagedGameError ? error.gameId : undefined })
    } finally {
      clearTimeout(timer)
      if (mine()) setWaiting(null)
    }
  }, [])
  return { waiting, failure, run, cancel }
}
